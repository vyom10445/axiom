"""A research workflow run (Session 4.9, docs/ARCHITECTURE.md §6.21, AI Research Agents).

One coordinated workflow over 2–5 papers of a workspace: analyze each paper, compare
them, find recurring limitations and gaps, then write a synthesis citing only what the
earlier steps verified. Each step reuses an existing service (paper analysis,
comparison, gap finding); this row holds the workflow's state:

    papers      the papers, in order (they're lettered A, B, … in this order)
    steps       each step's state: pending → running → completed | skipped | failed
    result      the synthesis, with every statement and passage it relies on (a snapshot,
                so its references survive if the comparison or an analysis changes later)

A run is `queued` → `running` → `completed` | `failed`. A failed run (or one interrupted
by a restart) can be resumed: finished steps are kept, and it continues at the step that
failed, so no LLM request is repeated.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin

WORKFLOW_STATUSES = ("queued", "running", "completed", "failed")


class ResearchWorkflow(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "research_workflows"
    __table_args__ = (
        CheckConstraint(f"status IN ({', '.join(repr(s) for s in WORKFLOW_STATUSES)})", name="status_valid"),
        CheckConstraint("status <> 'completed' OR result IS NOT NULL", name="result_when_completed"),
        CheckConstraint("jsonb_typeof(paper_ids) = 'array' AND jsonb_typeof(steps) = 'array'", name="lists"),
    )

    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    # Where it was started from; the workflow (and its result) outlives the workspace.
    workspace_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("workspaces.id", ondelete="SET NULL"), index=True)
    paper_ids: Mapped[list[str]] = mapped_column(JSONB)  # ordered: A, B, …
    status: Mapped[str] = mapped_column(String(10), server_default="queued")
    steps: Mapped[list[dict[str, Any]]] = mapped_column(JSONB)
    # The records the steps produced or reused (the result keeps its own snapshot too).
    comparison_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("paper_comparisons.id", ondelete="SET NULL"))
    gap_analysis_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("gap_analyses.id", ondelete="SET NULL"))
    result: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    synthesizer_version: Mapped[int | None] = mapped_column(Integer)
    model: Mapped[str | None] = mapped_column(String(200))
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Written at every transition: a running workflow whose heartbeat is old was interrupted.
    heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
