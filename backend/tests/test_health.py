import logging

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_returns_ok():
    response = client.get("/health")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["database"] == "ok"


def test_every_response_says_how_long_it_took(caplog):
    timing_logger = logging.getLogger("app.timing")  # it does not propagate: listen on it directly
    timing_logger.addHandler(caplog.handler)
    try:
        response = client.get("/health")
    finally:
        timing_logger.removeHandler(caplog.handler)

    header = response.headers["server-timing"]
    assert header.startswith("app;dur=")
    assert "db;dur=" in header  # the health check runs one query
    line = next(r.getMessage() for r in caplog.records if r.name == "app.timing")
    assert line.startswith("GET /health 200: total=")
    assert "db.queries=" in line
