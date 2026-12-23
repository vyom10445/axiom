"""gap_analyses: research gaps found across 2–10 analyzed papers (Session 4.2,
docs/ARCHITECTURE.md §6.17).

One current gap analysis per set of papers (`owner_id` + `paper_set`, the sorted ids):
running it again on the same papers replaces it. The row is self-contained:

    result     the corpus (papers lettered A, B, …, what their analyses cover), each
               gap with its checked evidence level, and each paper's stated limitations
               and future work
    passages   a snapshot of every passage it shows, per paper letter, copied from the
               papers' analyses (readable even if a paper is analyzed again)

`workspace_id` is the workspace the corpus came from, when it came from one; deleting the
workspace keeps the analysis (SET NULL). `gap_analysis_papers` links it to its papers:
deleting a paper deletes the link, not the analysis, which then reports itself out of
date ("paper_removed").
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Table, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin

gap_analysis_papers = Table(
    "gap_analysis_papers",
    Base.metadata,
    Column("gap_analysis_id", ForeignKey("gap_analyses.id", ondelete="CASCADE"), primary_key=True),
    Column("paper_id", ForeignKey("papers.id", ondelete="CASCADE"), primary_key=True, index=True),
    Column("position", Integer, nullable=False),  # 0 = paper A, 1 = paper B, …
)


class GapAnalysis(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "gap_analyses"
    # Also serves owner-only queries: the index leads with owner_id.
    __table_args__ = (UniqueConstraint("owner_id", "paper_set", name="uq_gap_analyses_owner_id_paper_set"),)

    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    workspace_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("workspaces.id", ondelete="SET NULL"), index=True)
    # The papers' ids, sorted and comma-joined (ten UUIDs fit): the same set in any order is one analysis.
    paper_set: Mapped[str] = mapped_column(String(400))

    finder_version: Mapped[int] = mapped_column(Integer)
    model: Mapped[str] = mapped_column(String(200))
    result: Mapped[dict[str, Any]] = mapped_column(JSONB)
    passages: Mapped[dict[str, Any]] = mapped_column(JSONB)
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
