"""Request and response schemas for /api/v1/experiments (the Experiment Lab's records).

A run is either a *record* the user reports (`origin` "reported", Session 4.7: its status,
times and values are the user's; `started_at` / `completed_at` default to the moment a
status is reported) or an *execution* of a predefined template (`origin` "executed",
Session 4.8: its status, times, logs and values come from the execution, `execution` holds
the details). The two are never mixed: an executed run's results can't be edited.

Shapes:
    ExperimentCreate / ExperimentUpdate    the question: hypothesis, method, dataset, metrics to judge by
    RunCreate / RunUpdate                  one attempt: parameters, status, times, notes
    MetricsReplace                         a run's results: final values and curves, replaced as a whole
    ExecutionCreate                        queue a predefined template with parameters (Session 4.8)
    ExecutionInfo                          the templates, limits and whether a worker is running
    ExperimentRead, ExperimentList         what the server returns
"""

import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictFloat, StrictInt, StringConstraints, field_validator, model_validator

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=5000)]
Key = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]

# A measured value is a real number: no NaN or infinity (JSON can't carry them anyway,
# but Python's json accepts NaN, so it's refused explicitly).
FiniteFloat = Annotated[float, Field(allow_inf_nan=False)]
# Integers beyond 2^53 lose precision in JavaScript, which would silently show another value.
SafeInt = Annotated[StrictInt, Field(ge=-(2**53), le=2**53)]
# A parameter value keeps its JSON type: `true`, `3`, `0.001` and `"adamw"` are four kinds.
# All strict, so `true` isn't read as 1, `3` isn't read as 3.0, and an integer too large
# for SafeInt is refused instead of quietly becoming an imprecise float.
ParameterValue = (
    StrictBool
    | SafeInt
    | Annotated[StrictFloat, Field(allow_inf_nan=False)]
    | Annotated[str, StringConstraints(max_length=500)]
)

# What a user can report about a run done elsewhere ("queued" belongs to execution only).
ReportedStatus = Literal["planned", "running", "completed", "failed", "cancelled"]
RunStatus = Literal["planned", "queued", "running", "completed", "failed", "cancelled"]
Origin = Literal["reported", "executed"]
Goal = Literal["higher", "lower"]

MAX_PARAMETERS = 100
MAX_METRICS = 50
MAX_POINTS_PER_METRIC = 10_000
MAX_POINTS_PER_RUN = 20_000


def _unique(names: list[str], what: str) -> None:
    seen: set[str] = set()
    for name in names:
        if name in seen:
            raise ValueError(f"{what} {name!r} appears twice")
        seen.add(name)


class _RequestBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    @field_validator("description", "hypothesis", "method", "dataset", "dataset_details", "notes", check_fields=False)
    @classmethod
    def blank_is_none(cls, value: str | None) -> str | None:
        return value or None  # "" and "   " mean "not given"


class Parameter(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Key
    value: ParameterValue

    @field_validator("value", mode="before")
    @classmethod
    def integer_in_range(cls, value: object) -> object:
        # Checked before the union: a float would otherwise accept a too-large integer
        # and quietly round it (2^53 + 1 → 2^53).
        if isinstance(value, int) and not isinstance(value, bool) and abs(value) > 2**53:
            raise ValueError("integers must be within ±2^53 (9007199254740992); send larger values as text")
        return value


class MetricGoal(BaseModel):
    """A metric the experiment is judged by, and which direction is better (if either)."""

    model_config = ConfigDict(extra="forbid")

    name: Key
    goal: Goal | None = None


class _ExperimentFields(_RequestBody):
    description: LongText | None = None
    hypothesis: LongText | None = None
    method: ShortText | None = None
    dataset: ShortText | None = None
    dataset_details: LongText | None = None
    workspace_id: uuid.UUID | None = None
    paper_id: uuid.UUID | None = None

    @field_validator("metrics", check_fields=False)
    @classmethod
    def metric_names_unique(cls, value: list[MetricGoal] | None) -> list[MetricGoal] | None:
        if value is not None:
            _unique([m.name for m in value], "Metric")
        return value


class ExperimentCreate(_ExperimentFields):
    name: Name
    metrics: Annotated[list[MetricGoal], Field(max_length=MAX_METRICS)] = []


class ExperimentUpdate(_ExperimentFields):
    """PATCH: omitted fields stay; `null` clears an optional one. `name` and `metrics` can't be null."""

    name: Name | None = None
    metrics: Annotated[list[MetricGoal], Field(max_length=MAX_METRICS)] | None = None

    @field_validator("name", "metrics", mode="before")
    @classmethod
    def not_null(cls, value: object) -> object:
        if value is None:
            raise ValueError("can't be null")
        return value


class _RunFields(_RequestBody):
    notes: LongText | None = None
    started_at: datetime | None = None
    completed_at: datetime | None = None

    @field_validator("parameters", check_fields=False)
    @classmethod
    def parameter_names_unique(cls, value: list[Parameter] | None) -> list[Parameter] | None:
        if value is not None:
            _unique([p.name for p in value], "Parameter")
        return value

    @field_validator("started_at", "completed_at")
    @classmethod
    def has_timezone(cls, value: datetime | None) -> datetime | None:
        # A time without a zone is ambiguous: it can't be compared with stored times.
        if value is not None and value.tzinfo is None:
            raise ValueError("give a timezone (e.g. 2026-12-24T09:30:00Z)")
        return value


class RunCreate(_RunFields):
    """A new run. Starts `planned` unless another status is reported (e.g. recording a past run).

    `based_on_id`: copy that run's parameters (when `parameters` is omitted) and record where
    this one came from. The name defaults to "Run N".
    """

    name: Name | None = None
    parameters: Annotated[list[Parameter], Field(max_length=MAX_PARAMETERS)] | None = None
    status: ReportedStatus = "planned"
    based_on_id: uuid.UUID | None = None


class RunUpdate(_RunFields):
    """PATCH a run. A finished run's status, times and parameters are kept as recorded (409)."""

    name: Name | None = None
    parameters: Annotated[list[Parameter], Field(max_length=MAX_PARAMETERS)] | None = None
    status: ReportedStatus | None = None

    @field_validator("name", "parameters", "status", mode="before")
    @classmethod
    def not_null(cls, value: object) -> object:
        if value is None:
            raise ValueError("can't be null")
        return value


class MetricPoint(BaseModel):
    model_config = ConfigDict(extra="forbid")

    step: Annotated[int, Field(ge=0, le=1_000_000_000)]
    value: FiniteFloat


class MetricRecord(BaseModel):
    """One metric of one run: its final value, its curve (values by step), or both."""

    model_config = ConfigDict(extra="forbid")

    name: Key
    value: FiniteFloat | None = None
    points: Annotated[list[MetricPoint], Field(max_length=MAX_POINTS_PER_METRIC)] = []

    @model_validator(mode="after")
    def has_a_value(self) -> "MetricRecord":
        if self.value is None and not self.points:
            raise ValueError(f"{self.name!r} has no final value and no points")
        steps = [p.step for p in self.points]
        if len(set(steps)) != len(steps):
            raise ValueError(f"{self.name!r} has two values for one step")
        return self


class MetricsReplace(BaseModel):
    """A run's whole set of results. Metrics left out are removed."""

    model_config = ConfigDict(extra="forbid")

    metrics: Annotated[list[MetricRecord], Field(max_length=MAX_METRICS)]

    @model_validator(mode="after")
    def bounded(self) -> "MetricsReplace":
        _unique([m.name for m in self.metrics], "Metric")
        if sum(len(m.points) for m in self.metrics) > MAX_POINTS_PER_RUN:
            raise ValueError(f"at most {MAX_POINTS_PER_RUN} points per run")
        return self


# --- responses ---------------------------------------------------------------


class WorkspaceRef(BaseModel):
    id: uuid.UUID
    name: str


class PaperRef(BaseModel):
    id: uuid.UUID
    title: str


class RunRead(BaseModel):
    id: uuid.UUID
    experiment_id: uuid.UUID
    based_on_id: uuid.UUID | None
    name: str
    status: RunStatus
    parameters: list[Parameter]
    notes: str | None
    created_at: datetime
    updated_at: datetime
    started_at: datetime | None
    completed_at: datetime | None
    # Sorted by name; each with its final value and/or its points in step order.
    metrics: list[MetricRecord]
    # How the run came to be (Session 4.8): "reported" by the user, or "executed" by Axiom
    # from a predefined template. Everything below is set only for executed runs.
    origin: Origin
    execution: "ExecutionRead | None"


class ExperimentRead(BaseModel):
    id: uuid.UUID
    name: str
    description: str | None
    hypothesis: str | None
    method: str | None
    dataset: str | None
    dataset_details: str | None
    metrics: list[MetricGoal]
    workspace: WorkspaceRef | None
    paper: PaperRef | None
    created_at: datetime
    updated_at: datetime
    runs: list[RunRead]  # oldest first


class RunCounts(BaseModel):
    planned: int = 0
    queued: int = 0
    running: int = 0
    completed: int = 0
    failed: int = 0
    cancelled: int = 0


class ExperimentSummary(BaseModel):
    id: uuid.UUID
    name: str
    description: str | None
    method: str | None
    dataset: str | None
    metrics: list[MetricGoal]
    workspace: WorkspaceRef | None
    paper: PaperRef | None
    created_at: datetime
    # The latest change to the experiment or any of its runs.
    last_activity_at: datetime
    runs: RunCounts


class ExperimentList(BaseModel):
    items: list[ExperimentSummary]  # most recent activity first


# --- execution (Session 4.8, §4.20) ------------------------------------------------


class ExecutionRead(BaseModel):
    """What Axiom's execution recorded about an executed run."""

    template: str
    template_version: int
    queued_at: datetime | None
    heartbeat_at: datetime | None  # the worker's last sign of life while running
    progress: float | None  # 0–1, as the template reports it
    cancel_requested: bool
    failure_code: str | None  # timeout, cpu_limit, memory_limit, crashed, bad_output, worker_lost, cancelled
    failure_detail: str | None
    logs: str | None
    # Python, numpy, platform, the limits, duration and peak memory (once it ran)
    environment: dict[str, Any] | None


RunRead.model_rebuild()

TemplateParamValue = StrictBool | SafeInt | Annotated[StrictFloat, Field(allow_inf_nan=False)] | Annotated[str, StringConstraints(max_length=100)]


class ExecutionCreate(_RequestBody):
    """Queue a predefined template. `parameters` are by name; missing ones take the template's
    defaults, and each is checked against the template's bounds (422 otherwise)."""

    template: Annotated[str, StringConstraints(min_length=1, max_length=50)]
    parameters: Annotated[dict[Key, TemplateParamValue], Field(max_length=MAX_PARAMETERS)] = {}
    name: Name | None = None
    notes: LongText | None = None
    based_on_id: uuid.UUID | None = None


class TemplateParamRead(BaseModel):
    name: str
    kind: Literal["float", "int", "choice"]
    default: float | int | str
    description: str
    minimum: float | None
    maximum: float | None
    choices: list[str]
    log: bool


class TemplateMetricRead(BaseModel):
    name: str
    goal: Goal | None
    description: str
    curve: bool


class TemplateRead(BaseModel):
    id: str
    version: int
    title: str
    summary: str
    params: list[TemplateParamRead]
    metrics: list[TemplateMetricRead]
    notes: list[str]


class LimitsRead(BaseModel):
    wall_seconds: float
    cpu_seconds: float
    memory_mb: int
    processes: int  # the launcher and the interpreter: a template can't start other programs
    max_active_per_user: int


class WorkerRead(BaseModel):
    online: bool  # a worker's heartbeat is recent
    last_seen_at: datetime | None
    command: str  # how to start one


class ExecutionInfo(BaseModel):
    templates: list[TemplateRead]
    limits: LimitsRead
    worker: WorkerRead
    # True only where the limits are implemented (Windows Job Objects); elsewhere nothing runs.
    supported: bool
