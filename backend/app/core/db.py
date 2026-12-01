"""Database connection: engine, session factory and the Base class for models."""

import sqlite3
import time
from collections.abc import Generator

from fastapi import Request
from sqlalchemy import JSON, MetaData, create_engine, event, exc
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import settings

# SQLite needs this flag because FastAPI may use the connection from another thread
connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}

_pool = (
    {} if settings.database_url.startswith("sqlite") else
    {"pool_size": settings.db_pool_size, "max_overflow": settings.db_max_overflow}
)
engine = create_engine(settings.database_url, connect_args=connect_args, **_pool)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

# Every query is a round trip to the database (about 60 ms to Supabase from here), so a connection is only checked
# ("pinged") before use when it sat idle in the pool for this long; one used moments ago is not checked again.
PING_AFTER_IDLE_SECONDS = 30


@event.listens_for(engine, "checkin")
def _mark_idle(_dbapi_connection, record) -> None:
    record.info["idle_since"] = time.monotonic()


@event.listens_for(engine, "checkout")
def _ping_if_idle(dbapi_connection, record, _proxy) -> None:
    """Like pool_pre_ping, but only for connections idle for PING_AFTER_IDLE_SECONDS. A dead connection is
    replaced by a new one (the pool retries the checkout on DisconnectionError). A new connection has no
    "idle_since" (its info is cleared when it is invalidated), so it is not pinged."""
    idle_since = record.info.get("idle_since")
    if idle_since is None or time.monotonic() - idle_since < PING_AFTER_IDLE_SECONDS:
        return
    try:
        alive = engine.dialect.do_ping(dbapi_connection)
    except Exception as error:
        raise exc.DisconnectionError() from error
    if not alive:
        raise exc.DisconnectionError()


@event.listens_for(Engine, "connect")
def _enable_sqlite_foreign_keys(dbapi_connection, _connection_record) -> None:
    """SQLite ignores foreign keys (and ON DELETE CASCADE) unless this is switched on."""
    if isinstance(dbapi_connection, sqlite3.Connection):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


# Type of every JSON column: JSONB on PostgreSQL, plain JSON on SQLite (tests). PostgreSQL's json type has no
# equality operator, so a query that compares whole rows (SELECT DISTINCT, GROUP BY, UNION) fails on it; jsonb
# has one, and is also smaller and faster to read.
JsonType = JSON().with_variant(JSONB(), "postgresql")

# Fixed constraint names, so migrations are the same on SQLite and PostgreSQL
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    """All SQLAlchemy models inherit from this class (Alembic reads Base.metadata)."""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)


def get_db(request: Request) -> Generator[Session, None, None]:
    """FastAPI dependency: one database session per request, always closed.

    GET requests only read, so on PostgreSQL they run in autocommit: no BEGIN before the first query and no
    ROLLBACK when the connection goes back to the pool, two round trips fewer on every page load. (The one GET
    that writes, the Gmail OAuth callback, commits a single change, which autocommit stores the same way.)
    """
    db = SessionLocal()
    try:
        if request.method == "GET" and engine.dialect.name == "postgresql":
            db.connection(execution_options={"isolation_level": "AUTOCOMMIT"})
        yield db
    finally:
        db.close()
