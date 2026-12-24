"""Experiment Lab records: experiments, their runs and the runs' results (Session 4.7,
docs/ARCHITECTURE.md §6.19).

**Records, not executions.** Nothing here runs code or produces a result. A run's status
and timestamps are what the user reports, and its metrics are the values they enter.
The rules below keep those records honest and their history intact:

- A run starts `planned`. Results can be recorded only once it is reported running or
  finished: a planned run hasn't produced anything.
- A finished run (completed, failed, cancelled) keeps its status, times and parameters.
  To try another configuration, copy it into a new run (`based_on_id`). Its name, notes
  and recorded results stay editable, for corrections.
- Times default to the moment a status is reported (started_at when it starts running,
  completed_at when it finishes). Given times can't be in the future, and a run can't
  finish before it started.

Executed runs (Session 4.8, `origin` "executed", services/experiment_execution.py) follow
stricter rules here: their status, times, parameters and results come only from the
execution, so none of them can be edited or reported by hand. Their name and notes can.

Ownership: every query filters by `owner_id`; runs are reached through their experiment,
so another user's experiment or run is a NotFoundError. Write functions commit.
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, insert, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.models import Experiment, ExperimentMetric, ExperimentRun
from app.models.experiment import FINISHED_STATUSES, RUN_STATUSES
from app.services.errors import ConflictError, InvalidRequestError, NotFoundError
from app.services.papers import get_paper
from app.services.workspaces import get_workspace

EXPERIMENT_FIELDS = frozenset(
    {"name", "description", "hypothesis", "method", "dataset", "dataset_details", "metrics", "workspace_id", "paper_id"}
)
RUN_FIELDS = frozenset({"name", "parameters", "notes", "status", "started_at", "completed_at"})
# Fields a finished run keeps as recorded.
FROZEN_WHEN_FINISHED = frozenset({"parameters", "status", "started_at", "completed_at"})
# A reported time may be a little ahead of the server's clock (another machine's), not more.
CLOCK_TOLERANCE = timedelta(minutes=5)
RUN_NAME_TAKEN = "uq_experiment_runs_experiment_id_name"
MAX_METRICS = 50  # an experiment's design lists at most this many (schemas.experiments repeats it)

EXECUTED_MESSAGE = (
    "Axiom executed this run, so its status, times, parameters and results come from the execution. "
    "You can rename it and edit its notes."
)
FINISHED_MESSAGE = (
    "This run is finished, so its status, times and parameters are kept as recorded. "
    "Copy it into a new run to try something else."
)


@dataclass(frozen=True)
class ExperimentSummary:
    experiment: Experiment
    last_activity_at: datetime
    runs: dict[str, int] = field(default_factory=dict)  # status → count


# --- experiments ---------------------------------------------------------------


def list_experiments(
    db: Session, owner_id: uuid.UUID, *, workspace_id: uuid.UUID | None = None, paper_id: uuid.UUID | None = None
) -> list[ExperimentSummary]:
    """The user's experiments with their run counts, most recent activity first."""
    query = select(Experiment).where(Experiment.owner_id == owner_id)
    if workspace_id is not None:
        query = query.where(Experiment.workspace_id == workspace_id)
    if paper_id is not None:
        query = query.where(Experiment.paper_id == paper_id)
    experiments = db.scalars(query.options(selectinload(Experiment.workspace), selectinload(Experiment.paper))).all()
    if not experiments:
        return []

    ids = [e.id for e in experiments]
    counts: dict[uuid.UUID, dict[str, int]] = {}
    latest: dict[uuid.UUID, datetime] = {}
    # One grouped query for every experiment's counts and latest run change.
    for experiment_id, status, count, last in db.execute(
        select(ExperimentRun.experiment_id, ExperimentRun.status, func.count(), func.max(ExperimentRun.updated_at))
        .where(ExperimentRun.experiment_id.in_(ids))
        .group_by(ExperimentRun.experiment_id, ExperimentRun.status)
    ):
        counts.setdefault(experiment_id, {})[status] = count
        latest[experiment_id] = max(last, latest.get(experiment_id, last))

    summaries = [
        ExperimentSummary(
            experiment=e,
            last_activity_at=max(e.updated_at, latest.get(e.id, e.updated_at)),
            runs={s: counts.get(e.id, {}).get(s, 0) for s in RUN_STATUSES},
        )
        for e in experiments
    ]
    summaries.sort(key=lambda s: (s.last_activity_at, s.experiment.id), reverse=True)
    return summaries


def get_experiment(db: Session, owner_id: uuid.UUID, experiment_id: uuid.UUID) -> Experiment:
    """The experiment with its runs (oldest first) and their results."""
    experiment = db.scalars(
        select(Experiment)
        .where(Experiment.id == experiment_id, Experiment.owner_id == owner_id)
        .options(
            selectinload(Experiment.runs).selectinload(ExperimentRun.metrics),
            selectinload(Experiment.workspace),
            selectinload(Experiment.paper),
        )
    ).one_or_none()
    if experiment is None:
        raise NotFoundError("Experiment not found")
    return experiment


def create_experiment(db: Session, owner_id: uuid.UUID, fields: Mapping[str, Any]) -> Experiment:
    _check_fields(fields, EXPERIMENT_FIELDS)
    _check_links(db, owner_id, fields)
    experiment = Experiment(owner_id=owner_id, **fields)
    db.add(experiment)
    db.commit()
    return get_experiment(db, owner_id, experiment.id)


def update_experiment(
    db: Session, owner_id: uuid.UUID, experiment_id: uuid.UUID, changes: Mapping[str, Any]
) -> Experiment:
    _check_fields(changes, EXPERIMENT_FIELDS)
    experiment = get_experiment(db, owner_id, experiment_id)
    _check_links(db, owner_id, changes)
    for name, value in changes.items():
        setattr(experiment, name, value)
    db.commit()
    db.expire_all()  # reload the workspace / paper relationships for the new ids
    return get_experiment(db, owner_id, experiment_id)


def delete_experiment(db: Session, owner_id: uuid.UUID, experiment_id: uuid.UUID) -> None:
    """Delete the experiment with its runs and results. Its workspace and paper stay.

    One SQL DELETE, and the database's ON DELETE CASCADE removes the runs and metric rows.
    (`db.delete()` on the loaded experiment would make the ORM delete each loaded row itself.)
    """
    result = db.execute(delete(Experiment).where(Experiment.id == experiment_id, Experiment.owner_id == owner_id))
    if result.rowcount == 0:
        raise NotFoundError("Experiment not found")
    db.commit()


def _check_links(db: Session, owner_id: uuid.UUID, fields: Mapping[str, Any]) -> None:
    """A linked workspace or paper must be the user's own (otherwise 404, like any foreign id)."""
    if fields.get("workspace_id") is not None:
        get_workspace(db, owner_id, fields["workspace_id"])
    if fields.get("paper_id") is not None:
        get_paper(db, owner_id, fields["paper_id"])


# --- runs ----------------------------------------------------------------------


def get_run(db: Session, owner_id: uuid.UUID, experiment_id: uuid.UUID, run_id: uuid.UUID) -> ExperimentRun:
    run = db.scalars(
        select(ExperimentRun)
        .join(Experiment)
        .where(ExperimentRun.id == run_id, ExperimentRun.experiment_id == experiment_id, Experiment.owner_id == owner_id)
        .options(selectinload(ExperimentRun.metrics))
    ).one_or_none()
    if run is None:
        raise NotFoundError("Run not found")
    return run


def create_run(
    db: Session, owner_id: uuid.UUID, experiment_id: uuid.UUID, fields: Mapping[str, Any], *, now: datetime | None = None
) -> ExperimentRun:
    """Record a new run. `based_on_id` copies that run's parameters unless others are given."""
    now = now or datetime.now(UTC)
    fields = dict(fields)
    based_on_id = fields.pop("based_on_id", None)
    _check_fields(fields, RUN_FIELDS)
    experiment = get_experiment(db, owner_id, experiment_id)

    parameters = fields.pop("parameters", None)
    if based_on_id is not None:
        source = next((r for r in experiment.runs if r.id == based_on_id), None)
        if source is None:
            raise NotFoundError("The run to copy isn't in this experiment")
        if parameters is None:
            parameters = [dict(p) for p in source.parameters]

    name = fields.pop("name", None) or next_run_name(experiment)
    run = ExperimentRun(experiment_id=experiment.id, based_on_id=based_on_id, name=name, parameters=parameters or [])
    run.status, run.started_at, run.completed_at = "planned", None, None
    _apply_state(run, fields, now)
    run.notes = fields.get("notes")
    db.add(run)
    commit_or_conflict(db, name)
    return get_run(db, owner_id, experiment_id, run.id)


def update_run(
    db: Session,
    owner_id: uuid.UUID,
    experiment_id: uuid.UUID,
    run_id: uuid.UUID,
    changes: Mapping[str, Any],
    *,
    now: datetime | None = None,
) -> ExperimentRun:
    _check_fields(changes, RUN_FIELDS)
    now = now or datetime.now(UTC)
    run = get_run(db, owner_id, experiment_id, run_id)
    if run.origin == "executed":
        changed = {k for k in FROZEN_WHEN_FINISHED & changes.keys() if changes[k] != getattr(run, k)}
        if changed:
            raise ConflictError(EXECUTED_MESSAGE)
    elif run.status in FINISHED_STATUSES:
        # Sending the same value back (a form that posts every field) isn't a change.
        changed = {k for k in FROZEN_WHEN_FINISHED & changes.keys() if changes[k] != getattr(run, k)}
        if changed:
            raise ConflictError(FINISHED_MESSAGE)
    else:
        if "parameters" in changes:
            run.parameters = changes["parameters"]
        _apply_state(run, changes, now)
    if "name" in changes:
        run.name = changes["name"]
    if "notes" in changes:
        run.notes = changes["notes"]
    commit_or_conflict(db, run.name)
    db.expire_all()
    return get_run(db, owner_id, experiment_id, run_id)


def delete_run(db: Session, owner_id: uuid.UUID, experiment_id: uuid.UUID, run_id: uuid.UUID) -> None:
    """Delete the run and its results (cascade). Runs copied from it keep their parameters (based_on_id → NULL)."""
    run = get_run(db, owner_id, experiment_id, run_id)
    db.execute(delete(ExperimentRun).where(ExperimentRun.id == run.id))
    db.commit()


def _apply_state(run: ExperimentRun, changes: Mapping[str, Any], now: datetime) -> None:
    """Move a run that isn't finished to its reported status, and set its times.

    Starting it running stamps `started_at` (now, unless given); finishing it stamps
    `completed_at`. Going back to planned clears both. Times are checked against each
    other and the clock; the database CHECKs repeat the same rules.
    """
    status = changes.get("status", run.status)
    started = changes["started_at"] if "started_at" in changes else run.started_at
    completed = changes["completed_at"] if "completed_at" in changes else run.completed_at

    if status == "planned":
        if changes.get("started_at") or changes.get("completed_at"):
            raise InvalidRequestError("A planned run hasn't started: report it running or finished to give its times.")
        started = completed = None
    elif status == "running":
        if changes.get("completed_at"):
            raise InvalidRequestError("Only a finished run has a completion time.")
        started, completed = started or now, None
    else:  # finished
        completed = completed or now

    for label, moment in (("start", started), ("completion", completed)):
        if moment is not None and moment > now + CLOCK_TOLERANCE:
            raise InvalidRequestError(f"The {label} time is in the future.")
    if started is not None and completed is not None and completed < started:
        raise InvalidRequestError("A run can't finish before it started.")
    run.status, run.started_at, run.completed_at = status, started, completed


def next_run_name(experiment: Experiment) -> str:
    taken = {r.name for r in experiment.runs}
    n = len(experiment.runs) + 1
    while f"Run {n}" in taken:
        n += 1
    return f"Run {n}"


# --- results ---------------------------------------------------------------------


def replace_metrics(
    db: Session, owner_id: uuid.UUID, experiment_id: uuid.UUID, run_id: uuid.UUID, metrics: Sequence[Mapping[str, Any]]
) -> ExperimentRun:
    """Replace a run's recorded results: `[{name, value | None, points: [{step, value}]}]`.

    One unit of work: the old rows are deleted and the new ones inserted, so a failure
    leaves the previous results untouched.
    """
    run = get_run(db, owner_id, experiment_id, run_id)
    if run.origin == "executed":
        raise ConflictError(EXECUTED_MESSAGE)
    if run.status == "planned":
        raise ConflictError("A planned run has no results yet. Report it running or finished first.")

    # The DELETE is executed before the INSERT on purpose. Left to the ORM's unit of
    # work, one flush would insert the new rows before deleting the old ones, and a
    # metric recorded again (same run, name and step) would hit the unique constraint.
    db.execute(delete(ExperimentMetric).where(ExperimentMetric.run_id == run.id))
    rows = []
    for metric in metrics:
        if metric.get("value") is not None:
            rows.append({"id": uuid.uuid7(), "run_id": run.id, "name": metric["name"], "step": None, "value": metric["value"]})
        rows.extend(
            {"id": uuid.uuid7(), "run_id": run.id, "name": metric["name"], "step": p["step"], "value": p["value"]}
            for p in metric.get("points", [])
        )
    if rows:
        db.execute(insert(ExperimentMetric), rows)  # one executemany, not 20,000 ORM objects
    run.updated_at = func.now()  # the run changed, even though none of its own columns did
    db.commit()
    db.expire_all()
    return get_run(db, owner_id, experiment_id, run_id)


def metric_records(run: ExperimentRun) -> list[dict[str, Any]]:
    """A run's metric rows grouped per metric: `{name, value, points}` (rows come sorted by name, step)."""
    records: dict[str, dict[str, Any]] = {}
    for row in run.metrics:
        record = records.setdefault(row.name, {"name": row.name, "value": None, "points": []})
        if row.step is None:
            record["value"] = row.value
        else:
            record["points"].append({"step": row.step, "value": row.value})
    for record in records.values():
        record["points"].sort(key=lambda p: p["step"])
    return list(records.values())


# --- helpers -----------------------------------------------------------------------


def _check_fields(fields: Mapping[str, Any], allowed: frozenset[str]) -> None:
    unknown = set(fields) - allowed
    if unknown:  # the schemas forbid extra fields, so this is a programming error
        raise ValueError(f"Not editable: {sorted(unknown)}")


def commit_or_conflict(db: Session, name: str) -> None:
    """Commit, turning the run-name constraint into a ConflictError (the constraint can't race)."""
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        if getattr(error.orig.diag, "constraint_name", None) == RUN_NAME_TAKEN:
            raise ConflictError(f"This experiment already has a run named {name!r}") from error
        raise
