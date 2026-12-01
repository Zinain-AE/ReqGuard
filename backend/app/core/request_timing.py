"""Request timings: one "app.timing" log line per request, plus a Server-Timing header for the browser.

    GET /projects/{project_id}/requirements 200: total=412ms db=301ms db.queries=21

The middleware runs every request inside core.timing.timed, so the steps that code marks (pair checks, accept)
and the SQL statements (counted by the engine hooks below) are added to that request's line. Sync endpoints run
in a worker thread that gets a copy of the context, so they add to the same Timings object.
"""

import logging
import time

from sqlalchemy import event
from sqlalchemy.engine import Engine
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core import timing

logger = logging.getLogger("app.timing")


def configure_logging() -> None:
    """Under plain uvicorn nothing handles "app.timing" INFO lines; give it a handler of its own."""
    if not logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
        logger.addHandler(handler)
        logger.setLevel(logging.INFO)
        logger.propagate = False


@event.listens_for(Engine, "before_cursor_execute")
def _query_started(conn, _cursor, _statement, _parameters, _context, _executemany) -> None:
    conn.info.setdefault("query_started", []).append(time.perf_counter())


@event.listens_for(Engine, "after_cursor_execute")
def _query_finished(conn, _cursor, _statement, _parameters, _context, _executemany) -> None:
    started = conn.info["query_started"].pop()
    timings = timing.current()
    if timings is not None:
        timings.add("db", time.perf_counter() - started)
        timings.count("db.queries")


class RequestTimingMiddleware:
    """Pure ASGI middleware (it does not buffer streamed responses such as voice note audio)."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        status = 0
        with timing.timed(scope["method"]) as timings:

            async def send_with_timing(message: Message) -> None:
                nonlocal status
                if message["type"] == "http.response.start":
                    status = message["status"]
                    value = f"app;dur={timings.total * 1000:.1f}"
                    if "db" in timings.steps:
                        value += f", db;dur={timings.steps['db'] * 1000:.1f}"
                    message.setdefault("headers", [])
                    message["headers"] = [*message["headers"], (b"server-timing", value.encode())]
                await send(message)

            try:
                await self.app(scope, receive, send_with_timing)
            finally:
                # The router writes the matched route into the scope: log the template, not the ids
                route = scope.get("route")
                path = getattr(route, "path", None) or scope["path"]
                timings.name = f"{scope['method']} {path} {status}"
