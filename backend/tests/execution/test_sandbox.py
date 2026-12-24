"""The sandbox's limits, checked against children that misbehave on purpose (Windows only)."""

import json
import os
import sys
import time
from pathlib import Path

import pytest

from app.execution.sandbox import Limits, run_job

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="the limits are Windows Job Objects")

MISBEHAVE = Path(__file__).parent / "children" / "misbehave.py"


def misbehave(kind: str, **limits) -> object:
    return run_job({"template": kind, "parameters": {}}, limits=Limits(**limits), runner=MISBEHAVE)


def test_a_real_template_runs_and_reports_its_environment() -> None:
    outcome = run_job({"template": "logistic_regression", "parameters": {"epochs": 20}})
    assert outcome.failure is None, outcome.stderr_tail
    events = [json.loads(line) for line in outcome.lines]
    assert events[0]["event"] == "environment" and events[0]["numpy"]
    assert events[-1] == {"event": "done"}
    assert sum(e["event"] == "metric" and e["name"] == "train_loss" for e in events) == 20


def test_the_child_sees_no_secrets_and_an_empty_folder(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GEMINI_API_KEY", "not-a-real-key")
    monkeypatch.setenv("DATABASE_URL", "postgresql://example")
    outcome = misbehave("inspect")
    seen = json.loads(outcome.lines[0])
    assert "GEMINI_API_KEY" not in seen["env"] and "DATABASE_URL" not in seen["env"] and "PATH" not in seen["env"]
    assert set(seen["env"]) <= {"SYSTEMROOT", "OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "PYTHONHASHSEED"}
    assert seen["files"] == []
    assert Path(seen["cwd"]).name.startswith("axiom-run-")
    assert not Path(seen["cwd"]).exists()  # deleted afterwards
    assert seen["flags"] == 1  # isolated mode


def test_a_sleeping_child_is_stopped_at_the_wall_clock_limit() -> None:
    start = time.monotonic()
    outcome = misbehave("sleep", wall_seconds=2)
    assert outcome.failure == "timeout"
    assert time.monotonic() - start < 8
    assert outcome.lines == ['{"event": "log", "message": "sleeping"}']  # output before the limit is kept


def test_a_spinning_child_is_stopped_at_the_cpu_limit() -> None:
    outcome = misbehave("spin", cpu_seconds=1.5, wall_seconds=30)
    assert outcome.failure == "cpu_limit", outcome


def test_memory_is_capped() -> None:
    outcome = misbehave("memory", memory_mb=256, wall_seconds=30)
    assert outcome.failure == "memory_limit", outcome
    # The child tries to grow without end; it's stopped near the cap. (The job's peak counter
    # reads a little above the limit it enforces: measured 267 MB for 256 MB.)
    assert outcome.peak_memory_mb < 256 * 1.15


def test_the_child_cant_start_other_programs() -> None:
    outcome = misbehave("spawn")
    assert json.loads(outcome.lines[0])["result"] == "refused"


@pytest.mark.parametrize("kind", ["flood", "long_line"])
def test_output_is_bounded(kind: str) -> None:
    outcome = misbehave(kind, max_output_bytes=200_000, wall_seconds=20)
    assert outcome.failure == "output_limit"


def test_a_crash_keeps_the_end_of_its_traceback() -> None:
    outcome = misbehave("crash")
    assert outcome.failure == "crashed"
    assert "ValueError: a template bug" in outcome.stderr_tail
    assert outcome.lines == ['{"event": "log", "message": "about to fail"}']


def test_cancelling_stops_the_child() -> None:
    asked = {"n": 0}

    def stop() -> bool:
        asked["n"] += 1
        return asked["n"] >= 2

    outcome = run_job({"template": "sleep", "parameters": {}}, limits=Limits(wall_seconds=30), runner=MISBEHAVE, should_stop=stop)
    assert outcome.failure == "cancelled"


def test_nothing_is_left_running(monkeypatch: pytest.MonkeyPatch) -> None:
    import psutil

    before = {p.pid for p in psutil.Process(os.getpid()).children(recursive=True)}
    misbehave("sleep", wall_seconds=1)
    after = {p.pid for p in psutil.Process(os.getpid()).children(recursive=True)}
    assert after <= before
