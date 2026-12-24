"""Controlled execution of predefined experiment templates (Session 4.8, ARCHITECTURE §6.20).

Two halves, in two processes:

- **The API** (`queue_run`, `cancel_run`, `execution_info`) only writes rows. Queueing
  validates the template and its parameters and inserts a run with status `queued`. The
  API process never starts an execution.
- **The worker** (`app.commands.worker`: `claim_next`, `execute`, `recover_stale`) takes
  queued runs one at a time and runs each in a limited child process
  (`app.execution.sandbox`). It validates everything the child writes before anything is
  stored: known events only, declared metrics only, finite values, unique steps, bounded
  counts.

Lifecycle of an executed run:

    queued ──claim──▶ running ──▶ completed   the child exited cleanly and said "done"
       │                 │ ├────▶ failed      timeout, CPU or memory limit, crash, bad output,
       │                 │ │                  or the worker vanished (heartbeat too old)
       └──cancel──▶ cancelled ◀── cancel (the worker stops the child within about a second)

Nothing is retried automatically: a failed run says why, and re-running is the user's call.
Results go through the existing tables (experiment_metrics); parameters are stored in the
same `[{name, value}]` list as reported runs, so Compare treats both kinds the same way.
A template that diverges still *completed*: the execution worked, and its `diverged`
metric records what happened.
"""

import json
import logging
import math
import os
import socket
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.orm import Session

from app.execution.sandbox import Limits, run_job
from app.execution.templates import TEMPLATES, Template, validate_parameters
from app.models import ExecutionWorker, Experiment, ExperimentMetric, ExperimentRun
from app.services.errors import ConflictError, InvalidRequestError, NotFoundError
from app.services.experiments import MAX_METRICS, commit_or_conflict, get_experiment, get_run, next_run_name

log = logging.getLogger(__name__)

LIMITS = Limits(wall_seconds=60, cpu_seconds=60, memory_mb=512)
# A small number of controlled experiments: per user, at most this many queued or running.
MAX_ACTIVE_PER_USER = 5
# The worker writes a heartbeat every HEARTBEAT seconds; a running run whose heartbeat is
# older than STALE_AFTER lost its worker. Larger than the wall limit would be too slow to
# notice, smaller than a few heartbeats would misfire under load.
HEARTBEAT = timedelta(seconds=2)
STALE_AFTER = timedelta(seconds=20)
WORKER_ONLINE_WITHIN = timedelta(seconds=15)
WORKER_COMMAND = "uv run python -m app.commands.worker"

MAX_LOG_CHARS = 32_000
MAX_POINTS_PER_RUN = 20_000  # the same bound as a reported run's results (schemas.experiments)

FAILURE_TEXT = {
    "worker_lost": "The worker stopped while this run was running. It wasn't retried: run it again to try.",
    "bad_output": "The template wrote output Axiom couldn't accept, so nothing it reported was saved.",
    "incomplete": "The template exited without finishing, so nothing it reported was saved.",
}


# --- the API side ------------------------------------------------------------------


def queue_run(
    db: Session,
    owner_id: uuid.UUID,
    experiment_id: uuid.UUID,
    *,
    template_id: str,
    parameters: dict[str, Any],
    name: str | None = None,
    notes: str | None = None,
    based_on_id: uuid.UUID | None = None,
    now: datetime | None = None,
) -> ExperimentRun:
    """Queue one execution of a predefined template. Returns the new `queued` run.

    The template's metrics that the experiment doesn't list yet are added to its design
    (with their goals), so Compare can judge them; the experiment's own entries are kept.
    """
    now = now or datetime.now(UTC)
    template = TEMPLATES.get(template_id)
    if template is None:
        raise InvalidRequestError(f"There's no template {template_id!r}.")
    try:
        values = validate_parameters(template, parameters)
    except ValueError as error:
        raise InvalidRequestError(f"{error}.") from error

    experiment = get_experiment(db, owner_id, experiment_id)
    if based_on_id is not None and not any(r.id == based_on_id for r in experiment.runs):
        raise NotFoundError("The run to copy isn't in this experiment")
    active = db.scalar(
        select(func.count())
        .select_from(ExperimentRun)
        .join(Experiment)
        .where(Experiment.owner_id == owner_id, ExperimentRun.status.in_(("queued", "running")))
    )
    if active >= MAX_ACTIVE_PER_USER:
        raise ConflictError(
            f"{active} runs are already queued or running. Wait for one to finish, or cancel one, before queueing another."
        )

    run = ExperimentRun(
        experiment_id=experiment.id,
        based_on_id=based_on_id,
        name=name or next_run_name(experiment),
        parameters=[{"name": k, "value": v} for k, v in values.items()],
        notes=notes,
        status="queued",
        origin="executed",
        template=template.id,
        template_version=template.version,
        queued_at=now,
    )
    db.add(run)
    _add_template_metrics(experiment, template)
    commit_or_conflict(db, run.name)
    return get_run(db, owner_id, experiment_id, run.id)


def _add_template_metrics(experiment: Experiment, template: Template) -> None:
    listed = {m["name"] for m in experiment.metrics}
    added = [{"name": m.name, "goal": m.goal} for m in template.metrics if m.name not in listed]
    room = MAX_METRICS - len(experiment.metrics)
    if added and room > 0:
        experiment.metrics = [*experiment.metrics, *added[:room]]  # a new list: JSONB changes need reassignment


def cancel_run(
    db: Session, owner_id: uuid.UUID, experiment_id: uuid.UUID, run_id: uuid.UUID, *, now: datetime | None = None
) -> ExperimentRun:
    """Cancel an executed run. A queued run is cancelled at once; a running one is asked to
    stop (the worker kills the child within about a second, then records it cancelled)."""
    now = now or datetime.now(UTC)
    run = get_run(db, owner_id, experiment_id, run_id)
    if run.origin != "executed":
        raise ConflictError("Only an executed run can be cancelled here. Report a recorded run's status instead.")
    if run.status == "queued":
        # A conditional UPDATE: if the worker claimed it a moment ago, this changes nothing.
        result = db.execute(
            update(ExperimentRun)
            .where(ExperimentRun.id == run.id, ExperimentRun.status == "queued")
            .values(status="cancelled", completed_at=now, failure_code="cancelled", failure_detail="Cancelled before it started.")
        )
        if result.rowcount == 0:
            db.execute(update(ExperimentRun).where(ExperimentRun.id == run.id).values(cancel_requested=True))
    elif run.status == "running":
        db.execute(update(ExperimentRun).where(ExperimentRun.id == run.id).values(cancel_requested=True))
    else:
        raise ConflictError("This run has already finished.")
    db.commit()
    db.expire_all()
    return get_run(db, owner_id, experiment_id, run_id)


def execution_info(db: Session, *, now: datetime | None = None) -> dict[str, Any]:
    now = now or datetime.now(UTC)
    last_seen = db.scalar(select(func.max(ExecutionWorker.heartbeat_at)))
    return {
        "templates": [_template_read(t) for t in TEMPLATES.values()],
        "limits": {**LIMITS.as_dict(), "max_active_per_user": MAX_ACTIVE_PER_USER},
        "worker": {
            "online": last_seen is not None and now - last_seen <= WORKER_ONLINE_WITHIN,
            "last_seen_at": last_seen,
            "command": WORKER_COMMAND,
        },
        "supported": os.name == "nt",
    }


def _template_read(t: Template) -> dict[str, Any]:
    return {
        "id": t.id,
        "version": t.version,
        "title": t.title,
        "summary": t.summary,
        "params": [{**p.__dict__, "choices": list(p.choices)} for p in t.params],
        "metrics": [m.__dict__ for m in t.metrics],
        "notes": list(t.notes),
    }


# --- the worker side ---------------------------------------------------------------


def register_worker(db: Session, *, now: datetime | None = None) -> uuid.UUID:
    now = now or datetime.now(UTC)
    worker = ExecutionWorker(hostname=socket.gethostname()[:255], pid=os.getpid(), started_at=now, heartbeat_at=now)
    db.add(worker)
    db.commit()
    return worker.id


def worker_heartbeat(db: Session, worker_id: uuid.UUID) -> None:
    db.execute(update(ExecutionWorker).where(ExecutionWorker.id == worker_id).values(heartbeat_at=func.now()))
    # Workers that stopped without unregistering (killed) are removed once clearly gone.
    db.execute(delete(ExecutionWorker).where(ExecutionWorker.heartbeat_at < func.now() - timedelta(hours=1)))
    db.commit()


def unregister_worker(db: Session, worker_id: uuid.UUID) -> None:
    db.execute(delete(ExecutionWorker).where(ExecutionWorker.id == worker_id))
    db.commit()


def recover_stale(db: Session, *, now: datetime | None = None) -> int:
    """Fail running executions whose worker stopped sending heartbeats. Returns how many."""
    now = now or datetime.now(UTC)
    result = db.execute(
        update(ExperimentRun)
        .where(
            ExperimentRun.origin == "executed",
            ExperimentRun.status == "running",
            func.coalesce(ExperimentRun.heartbeat_at, ExperimentRun.started_at) < now - STALE_AFTER,
        )
        .values(
            status="failed",
            completed_at=now,
            progress=None,
            failure_code="worker_lost",
            failure_detail=FAILURE_TEXT["worker_lost"],
        )
    )
    db.commit()
    return result.rowcount


@dataclass(frozen=True)
class Claimed:
    run_id: uuid.UUID
    template: Template
    parameters: dict[str, Any]


def claim_next(db: Session, *, now: datetime | None = None) -> Claimed | None:
    """Take the oldest queued run, mark it running, and return what to execute.

    `FOR UPDATE SKIP LOCKED`: two workers never claim the same run, and neither waits on
    a row the other is claiming. A run whose template no longer exists (or has a newer
    version) fails here instead of running something other than what was queued.
    """
    now = now or datetime.now(UTC)
    run = db.scalars(
        select(ExperimentRun)
        .where(ExperimentRun.status == "queued")
        .order_by(ExperimentRun.queued_at, ExperimentRun.id)
        .limit(1)
        .with_for_update(skip_locked=True)
    ).one_or_none()
    if run is None:
        db.rollback()
        return None
    template = TEMPLATES.get(run.template or "")
    if template is None or template.version != run.template_version:
        run.status, run.started_at, run.completed_at = "failed", now, now
        run.failure_code = "template_changed"
        run.failure_detail = "This template changed after the run was queued, so it wasn't run. Queue it again."
        db.commit()
        return None
    try:
        parameters = validate_parameters(template, {p["name"]: p["value"] for p in run.parameters})
    except ValueError as error:
        run.status, run.started_at, run.completed_at = "failed", now, now
        run.failure_code, run.failure_detail = "bad_parameters", f"{error}."
        db.commit()
        return None
    run.status, run.started_at, run.heartbeat_at, run.progress = "running", now, now, 0.0
    db.commit()
    return Claimed(run.id, template, parameters)


class ProtocolError(Exception):
    """The child wrote something the worker doesn't accept."""


class _Collector:
    """Parses and checks the child's JSON lines as they arrive."""

    def __init__(self, template: Template) -> None:
        self.template = template
        self.metrics = {m.name: m for m in template.metrics}
        self.points: dict[tuple[str, int | None], float] = {}
        self.logs: list[str] = []
        self.log_chars = 0
        self.environment: dict[str, Any] = {}
        self.progress = 0.0
        self.done = False
        self.error: str | None = None

    def feed(self, line: str, elapsed: float) -> None:
        if self.error:
            return
        try:
            self._feed(line, elapsed)
        except ProtocolError as error:
            self.error = str(error)

    def _feed(self, line: str, elapsed: float) -> None:
        try:
            event = json.loads(line, parse_constant=_refuse_constant)
        except ValueError as error:
            raise ProtocolError(f"a line that isn't JSON: {line[:80]!r}") from error
        if not isinstance(event, dict) or not isinstance(event.get("event"), str):
            raise ProtocolError("a line without an event")
        if self.done:
            raise ProtocolError("output after it said it was done")
        kind = event["event"]
        if kind == "metric" or kind == "final":
            name, value = event.get("name"), event.get("value")
            spec = self.metrics.get(name) if isinstance(name, str) else None
            if spec is None:
                raise ProtocolError(f"a metric the template doesn't declare: {name!r}")
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
                raise ProtocolError(f"a value for {name} that isn't a finite number")
            step = None
            if kind == "metric":
                step = event.get("step")
                if not spec.curve or isinstance(step, bool) or not isinstance(step, int) or step < 0:
                    raise ProtocolError(f"a bad step for {name}")
            if (name, step) in self.points:
                raise ProtocolError(f"{name} reported twice for the same step")
            if len(self.points) >= MAX_POINTS_PER_RUN:
                raise ProtocolError(f"more than {MAX_POINTS_PER_RUN} values")
            self.points[(name, step)] = float(value)
        elif kind == "log":
            self._log(f"[{elapsed:6.2f} s] {event.get('message', '')}")
        elif kind == "progress":
            fraction = event.get("fraction")
            if isinstance(fraction, (int, float)) and not isinstance(fraction, bool) and 0 <= fraction <= 1:
                self.progress = float(fraction)
        elif kind == "environment":
            self.environment = {k: str(event.get(k, ""))[:100] for k in ("python", "numpy", "platform")}
        elif kind == "done":
            self.done = True
        else:
            raise ProtocolError(f"an unknown event {kind!r}")

    def _log(self, text: str) -> None:
        text = text[:2000]
        if self.log_chars + len(text) > MAX_LOG_CHARS:
            if not self.logs or not self.logs[-1].startswith("(log truncated"):
                self.logs.append("(log truncated: later lines weren't kept)")
            return
        self.logs.append(text)
        self.log_chars += len(text) + 1

    def logs_text(self) -> str:
        return "\n".join(self.logs)


def _refuse_constant(name: str) -> float:
    raise ValueError(f"{name} isn't a number")


def execute(
    session_scope: Callable[..., Any],
    claimed: Claimed,
    *,
    limits: Limits = LIMITS,
    runner=None,
    heartbeat: Callable[[], None] | None = None,
    shutting_down: Callable[[], bool] | None = None,
) -> str:
    """Run a claimed run in the sandbox and record the outcome. Returns the final status.

    While it runs, a heartbeat (and progress) is written every couple of seconds, and the
    run's `cancel_requested` is read (`heartbeat` also lets the worker refresh its own row;
    `shutting_down` stops the child when the worker is told to stop). At the end, one transaction stores the results (only
    for a clean, complete run), the logs, the environment and the final status.
    """
    collector = _Collector(claimed.template)
    started = datetime.now(UTC)
    last_beat = [started]

    def elapsed() -> float:
        return (datetime.now(UTC) - started).total_seconds()

    def on_line(line: str) -> None:
        collector.feed(line, elapsed())

    def should_stop() -> bool:
        # Called about once a second by the sandbox: write the heartbeat, read cancellation.
        now = datetime.now(UTC)
        with session_scope() as db:
            if now - last_beat[0] >= HEARTBEAT:
                db.execute(
                    update(ExperimentRun)
                    .where(ExperimentRun.id == claimed.run_id)
                    .values(heartbeat_at=now, progress=collector.progress)
                )
                db.commit()
                last_beat[0] = now
                if heartbeat:
                    heartbeat()
            requested = db.scalar(select(ExperimentRun.cancel_requested).where(ExperimentRun.id == claimed.run_id))
        # A run deleted while running (it can't be, but if) is stopped too.
        stopping = shutting_down is not None and shutting_down()
        return requested is None or bool(requested) or collector.error is not None or stopping

    collector._log(
        f"[  0.00 s] Starting template {claimed.template.id} v{claimed.template.version}; limits: "
        f"{limits.wall_seconds:g} s, {limits.cpu_seconds:g} s CPU, {limits.memory_mb} MB, no other programs"
    )
    kwargs = {"runner": runner} if runner is not None else {}
    outcome = run_job(
        {"template": claimed.template.id, "parameters": claimed.parameters},
        limits=limits,
        on_line=on_line,
        should_stop=should_stop,
        **kwargs,
    )

    failure, detail = outcome.failure, outcome.detail
    if collector.error:  # the protocol check outranks how the child ended: it was stopped for it
        failure, detail = "bad_output", f"{FAILURE_TEXT['bad_output']} It wrote {collector.error}."
    elif failure == "cancelled" and shutting_down is not None and shutting_down():
        failure, detail = "worker_stopped", "The worker was stopped while this run was running. It wasn't retried: run it again to try."
    elif failure is None and not collector.done:
        failure, detail = "incomplete", FAILURE_TEXT["incomplete"]
    if failure == "crashed" and outcome.stderr_tail:
        tail = outcome.stderr_tail.strip().splitlines()[-1][:300]
        detail = f"{detail} Last error line: {tail}"
    if outcome.stderr_tail and failure:
        collector._log("[stderr, last lines]\n" + "\n".join(outcome.stderr_tail.strip().splitlines()[-15:]))
    status = "completed" if failure is None else ("cancelled" if failure == "cancelled" else "failed")
    collector._log(
        f"[{outcome.duration_seconds:6.2f} s] {status.capitalize()}"
        + (f": {detail}" if detail else f", {len(collector.points)} values recorded")
    )

    environment = {
        **collector.environment,
        "template": claimed.template.id,
        "template_version": claimed.template.version,
        "limits": limits.as_dict(),
        "duration_seconds": outcome.duration_seconds,
        "peak_memory_mb": outcome.peak_memory_mb,
        "exit_code": outcome.exit_code,
    }
    with session_scope() as db:
        run = db.get(ExperimentRun, claimed.run_id, with_for_update=True)
        if run is None:  # deleted meanwhile
            return "gone"
        if status == "completed":
            # Only a complete, clean run's values are stored: a partial curve from a run
            # that was killed would look like a result it never produced.
            rows = [
                {"id": uuid.uuid7(), "run_id": run.id, "name": name, "step": step, "value": value}
                for (name, step), value in collector.points.items()
            ]
            db.execute(delete(ExperimentMetric).where(ExperimentMetric.run_id == run.id))
            if rows:
                db.execute(insert(ExperimentMetric), rows)
        now = datetime.now(UTC)
        run.status = status
        run.completed_at = max(now, run.started_at or now)
        run.progress = 1.0 if status == "completed" else run.progress
        run.heartbeat_at = now
        run.logs = collector.logs_text()
        run.environment = environment
        run.failure_code = failure
        run.failure_detail = detail or None
        db.commit()
    log.info("run %s %s (%s)", claimed.run_id, status, failure or "ok")
    return status
