"""Experiments, their runs and the runs' metric values (Session 4.7, docs/ARCHITECTURE.md §6.19).

    experiments ─1:N─▶ experiment_runs ─1:N─▶ experiment_metrics
       │                   └─ based_on_id: the run it was copied from (SET NULL)
       ├─ workspace_id (SET NULL)
       └─ paper_id     (SET NULL)

An experiment is the question: what is being tested (a hypothesis), with which method
and dataset, and which metrics it is judged by. A run is one attempt at it, with its
own configuration. A metric value belongs to one run: a final value (`step` is null)
or one point of a curve (loss at step 300).

**Two kinds of run, never confused** (`origin`):
- `reported` (Session 4.7): a record of work done elsewhere. Its status, times and metrics
  are what the user reports. It starts `planned`; metrics can only be recorded once it is
  reported running or finished.
- `executed` (Session 4.8): Axiom ran one of its predefined templates (app/execution/) in
  a limited child process. It starts `queued`; only the worker moves it on, and its
  status, times, logs and metrics come from the execution, never from the user.

History is kept:
- a finished run (completed, failed, cancelled) keeps its status and configuration:
  changing them means copying it into a new run (`based_on_id`), so earlier results
  always describe the configuration that produced them;
- deleting a paper or workspace unlinks experiments from it (SET NULL) instead of
  deleting them.

Parameters are a JSONB *list* of `{name, value}`, not an object: JSONB doesn't keep an
object's key order (it sorts keys by length, then bytes), and the order a researcher
wrote them in is part of reading a configuration.
"""

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import Boolean, CheckConstraint, DateTime, Double, ForeignKey, Index, Integer, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin

if TYPE_CHECKING:
    from app.models.paper import Paper
    from app.models.workspace import Workspace

RUN_STATUSES = ("planned", "queued", "running", "completed", "failed", "cancelled")
ORIGINS = ("reported", "executed")
# Finished: the run is over, whatever the outcome. Its record is then kept as it is.
FINISHED_STATUSES = ("completed", "failed", "cancelled")

_FINISHED_SQL = ", ".join(f"'{s}'" for s in FINISHED_STATUSES)


class Experiment(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "experiments"
    __table_args__ = (CheckConstraint("btrim(name) <> ''", name="name_not_blank"),)

    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    workspace_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("workspaces.id", ondelete="SET NULL"), index=True)
    paper_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("papers.id", ondelete="SET NULL"), index=True)

    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    hypothesis: Mapped[str | None] = mapped_column(Text)
    method: Mapped[str | None] = mapped_column(String(300))
    dataset: Mapped[str | None] = mapped_column(String(300))
    dataset_details: Mapped[str | None] = mapped_column(Text)
    # The metrics the experiment is judged by, in order: [{name, goal: higher | lower | null}].
    # The goal says which direction is better, so a comparison can name the best run.
    metrics: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, server_default="[]")

    workspace: Mapped["Workspace | None"] = relationship()
    paper: Mapped["Paper | None"] = relationship()
    runs: Mapped[list["ExperimentRun"]] = relationship(
        back_populates="experiment",
        order_by="ExperimentRun.created_at",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class ExperimentRun(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "experiment_runs"
    __table_args__ = (
        # Run names label a comparison, so two runs of one experiment can't share one.
        # The index leads with experiment_id, so it also serves "the runs of experiment X".
        UniqueConstraint("experiment_id", "name", name="uq_experiment_runs_experiment_id_name"),
        CheckConstraint("btrim(name) <> ''", name="name_not_blank"),
        CheckConstraint(f"status IN ({', '.join(repr(s) for s in RUN_STATUSES)})", name="status_valid"),
        # A finished run has a completion time, and only a finished run has one.
        CheckConstraint(f"(status IN ({_FINISHED_SQL})) = (completed_at IS NOT NULL)", name="completed_when_finished"),
        # A planned or queued run hasn't started.
        CheckConstraint("status NOT IN ('planned', 'queued') OR started_at IS NULL", name="not_started_yet"),
        CheckConstraint(f"origin IN ({', '.join(repr(o) for o in ORIGINS)})", name="origin_valid"),
        # An executed run names its template and version; a reported run has neither.
        CheckConstraint(
            "(origin = 'executed') = (template IS NOT NULL AND template_version IS NOT NULL)", name="template_when_executed"
        ),
        # Only an executed run waits in the queue, and an executed run is never "planned".
        CheckConstraint(
            "(status = 'queued' AND origin = 'executed') OR (status = 'planned' AND origin = 'reported') OR status NOT IN ('queued', 'planned')",
            name="queued_executed_planned_reported",
        ),
        CheckConstraint("progress IS NULL OR (progress >= 0 AND progress <= 1)", name="progress_fraction"),
        # The worker's queue: the oldest queued run first, from a small partial index.
        Index("ix_experiment_runs_queue", "queued_at", postgresql_where=text("status = 'queued'")),
        CheckConstraint(
            "started_at IS NULL OR completed_at IS NULL OR completed_at >= started_at", name="completed_after_started"
        ),
    )

    experiment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("experiments.id", ondelete="CASCADE"))
    based_on_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("experiment_runs.id", ondelete="SET NULL"), index=True)

    name: Mapped[str] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(20), server_default="planned")
    # [{name, value}], value a string, number or boolean.
    parameters: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, server_default="[]")
    notes: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # Execution (Session 4.8): set only on executed runs.
    origin: Mapped[str] = mapped_column(String(10), server_default="reported")
    template: Mapped[str | None] = mapped_column(String(50))
    template_version: Mapped[int | None] = mapped_column(Integer)
    queued_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # the worker's last sign of life
    progress: Mapped[float | None] = mapped_column(Double)  # 0–1, as the template reports it
    cancel_requested: Mapped[bool] = mapped_column(Boolean, server_default="false")
    logs: Mapped[str | None] = mapped_column(Text)  # the run's log, capped (services/experiment_execution.py)
    failure_code: Mapped[str | None] = mapped_column(String(30))  # timeout, cpu_limit, memory_limit, crashed, …
    failure_detail: Mapped[str | None] = mapped_column(Text)
    # What it ran with: Python, numpy, platform, the limits, duration and peak memory.
    environment: Mapped[dict[str, Any] | None] = mapped_column(JSONB)

    experiment: Mapped[Experiment] = relationship(back_populates="runs")
    metrics: Mapped[list["ExperimentMetric"]] = relationship(
        order_by="[ExperimentMetric.name, ExperimentMetric.step]",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class ExperimentMetric(UUIDPrimaryKeyMixin, Base):
    """One recorded value: a run's final value of a metric (`step` null), or one point of its curve."""

    __tablename__ = "experiment_metrics"
    __table_args__ = (
        # One final value per metric, and one value per step. NULLS NOT DISTINCT
        # (PostgreSQL 15+): without it, two rows with step NULL would count as different,
        # since NULL never equals NULL, and a run could hold two "final" accuracies.
        UniqueConstraint(
            "run_id", "name", "step", name="uq_experiment_metrics_run_id_name_step", postgresql_nulls_not_distinct=True
        ),
        CheckConstraint("btrim(name) <> ''", name="name_not_blank"),
        CheckConstraint("step IS NULL OR step >= 0", name="step_not_negative"),
        # float8 has NaN and ±Infinity; a measured value is neither.
        CheckConstraint("value NOT IN ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8)", name="value_finite"),
    )

    run_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("experiment_runs.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(100))
    step: Mapped[int | None] = mapped_column(Integer)
    value: Mapped[float] = mapped_column(Double)  # double precision


class ExecutionWorker(UUIDPrimaryKeyMixin, Base):
    """A running worker process (`app.commands.worker`), so the app can say whether queued
    runs will be picked up. Rows are removed when a worker stops; one whose heartbeat is
    old is treated as gone."""

    __tablename__ = "execution_workers"

    hostname: Mapped[str] = mapped_column(String(255))
    pid: Mapped[int] = mapped_column(Integer)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    heartbeat_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
