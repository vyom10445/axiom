"""Request and response schemas for /api/v1/research-workflows (Session 4.9, §4.21).

A workflow runs over 2–5 papers of a workspace: analyze each, compare them, find
recurring limitations and gaps, then synthesize. The response carries every step's state
and, once complete, the synthesis with the statements and passages it rests on:

    sentence.statements → statements[id] (comparison C…, gaps G…, a paper's limitations L…)
    statement.sources   → passages[letter][number] (the text, its section and PDF pages)
"""

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

StepStatus = Literal["pending", "running", "completed", "skipped", "failed"]
WorkflowStatus = Literal["queued", "running", "completed", "failed"]
Basis = Literal["stated", "pattern", "inferred", "hypothesis"]


class WorkflowCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    workspace_id: uuid.UUID
    # In order: they're lettered A, B, … Duplicates are refused by the service (422).
    paper_ids: list[uuid.UUID] = Field(min_length=2, max_length=5)


class StepError(BaseModel):
    code: str
    message: str
    retry_after: float | None = None


class StepRead(BaseModel):
    key: str
    kind: Literal["analyze", "compare", "find_gaps", "synthesize"]
    title: str
    paper_id: uuid.UUID | None
    letter: str | None
    status: StepStatus
    started_at: datetime | None
    completed_at: datetime | None
    detail: str | None
    output: dict[str, str] | None
    error: StepError | None


class WorkflowPaper(BaseModel):
    letter: str
    paper_id: uuid.UUID
    title: str  # "(deleted)" when the paper is gone


class WorkspaceRef(BaseModel):
    id: uuid.UUID
    name: str


class PassageRef(BaseModel):
    letter: str
    number: int


class Passage(BaseModel):
    number: int
    text: str
    section: str | None
    start_page: int
    end_page: int
    page_label: str


class Statement(BaseModel):
    """A verified statement from an earlier step."""

    source: Literal["comparison", "gaps", "analysis"]
    kind: str  # similarity | difference | conflict | a gap kind | limitation
    topic: str
    text: str
    basis: Basis
    papers: list[str]
    sources: list[PassageRef]
    research_question: str | None = None
    flags: dict[str, Any]


class Sentence(BaseModel):
    text: str
    statements: list[str]  # ids into `statements`
    invalid_statements: list[str]  # ids the model cited that weren't supplied
    status: Literal["supported", "unsupported"]
    basis: Basis | None  # the weakest of its statements'
    papers: list[str]
    sources: list[PassageRef]
    problems: list[str]  # no_valid_statements, named_paper_not_cited
    uncovered_papers: list[str]
    unmatched_numbers: list[str]
    unmatched_quotes: list[str]
    overclaims: list[str]
    miscounts: list[str]


class Section(BaseModel):
    key: str
    title: str
    sentences: list[Sentence]


class RecurringLimitations(BaseModel):
    across_papers: list[str]  # gap ids of kind repeated_limitation
    by_paper: dict[str, list[str]]  # letter → its own limitation ids


class Synthesis(BaseModel):
    papers: list[dict[str, Any]]
    sections: list[Section]
    statements: dict[str, Statement]
    recurring_limitations: RecurringLimitations
    passages: dict[str, list[Passage]]
    coverage: dict[str, Any]
    sources: dict[str, str]  # comparison_id, gap_analysis_id


class WorkflowSummary(BaseModel):
    id: uuid.UUID
    workspace: WorkspaceRef | None
    papers: list[WorkflowPaper]
    status: WorkflowStatus
    # Queued or running, but nothing happened for a long time (a restart): it can be resumed.
    interrupted: bool
    current_step: str | None  # the running or failed step's title
    steps_done: int
    steps_total: int
    llm_requests: int
    created_at: datetime
    started_at: datetime | None
    completed_at: datetime | None


class WorkflowRead(WorkflowSummary):
    steps: list[StepRead]
    comparison_id: uuid.UUID | None
    gap_analysis_id: uuid.UUID | None
    synthesis: Synthesis | None
    model: str | None
    synthesizer_version: int | None


class WorkflowList(BaseModel):
    items: list[WorkflowSummary]  # newest first
