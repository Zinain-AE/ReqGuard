"""Deployment guards (Step 14): the Render free plan has 512 MB of RAM and runs one worker.

- With SIMILARITY_ENABLED=false, starting the app must not load torch, sentence-transformers or spaCy.
- render.yaml must run migrations, then one uvicorn worker without --reload, with /health as its health check.
"""

import os
import subprocess
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
RENDER_YAML = BACKEND_DIR.parent / "render.yaml"

# Runs in a fresh interpreter: this pytest process may already have imported torch in another test
STARTUP_SCRIPT = """
import sys
import app.main
from app.nlp.preload import start_preload

assert start_preload() is None, "start_preload started a model load with SIMILARITY_ENABLED=false"
heavy = [m for m in ("torch", "sentence_transformers", "transformers", "spacy") if m in sys.modules]
assert not heavy, f"loaded at startup: {heavy}"
"""


def test_startup_without_similarity_loads_no_models() -> None:
    env = {
        **os.environ,
        "SIMILARITY_ENABLED": "false",
        "AUTO_SYNC_ENABLED": "false",
        "TRANSCRIPTION_WORKER_ENABLED": "false",
        "DATABASE_URL": "",
        "JWT_SECRET": "test-secret-not-for-production-0123456789",
    }
    result = subprocess.run(
        [sys.executable, "-c", STARTUP_SCRIPT],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert result.returncode == 0, result.stderr


def _render_value(text: str, key: str) -> str:
    """Value of the first `key: value` line in render.yaml (plain text: no YAML parser needed)."""
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith(f"{key}:"):
            return stripped.split(":", 1)[1].strip()
    raise AssertionError(f"{key} not found in render.yaml")


def test_render_start_command_runs_migrations_and_one_worker() -> None:
    text = RENDER_YAML.read_text(encoding="utf-8")
    start = _render_value(text, "startCommand")
    assert start.startswith("alembic upgrade head && ")
    assert "uvicorn app.main:app" in start
    assert "--workers 1" in start
    assert "--reload" not in start
    assert "$PORT" in start
    assert _render_value(text, "healthCheckPath") == "/health"
    assert _render_value(text, "rootDir") == "backend"


def test_render_turns_similarity_off() -> None:
    lines = [line.strip() for line in RENDER_YAML.read_text(encoding="utf-8").splitlines()]
    index = lines.index("- key: SIMILARITY_ENABLED")
    assert lines[index + 1] == 'value: "false"'


def test_render_yaml_holds_no_secret_values() -> None:
    """Secrets are entered in the Render dashboard: every key not in the fixed list must be `sync: false`."""
    fixed = {"PYTHON_VERSION", "SIMILARITY_ENABLED", "AUTO_SYNC_ENABLED", "TRANSCRIPTION_WORKER_ENABLED", "KEEP_AUDIO"}
    lines = [line.strip() for line in RENDER_YAML.read_text(encoding="utf-8").splitlines()]
    keys = [(i, line.removeprefix("- key:").strip()) for i, line in enumerate(lines) if line.startswith("- key:")]
    assert keys
    for i, key in keys:
        if key not in fixed:
            assert lines[i + 1] == "sync: false", key
