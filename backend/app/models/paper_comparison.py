"""paper_comparisons: a comparison of 2–5 analyzed papers (Session 3.9, docs/ARCHITECTURE.md §6.15).

One current comparison per set of papers (`owner_id` + `paper_set`, the sorted ids):
comparing the same papers again replaces it. The row is self-contained:

    result     the papers (lettered A, B, …), and per dimension each paper's analysis
               items plus the validated similarities, differences and conflicts
    passages   a snapshot of every passage it cites, per paper letter, copied from the
               papers' analyses (so it stays readable if a paper is analyzed again)

`paper_comparison_papers` links it to its papers. Deleting a paper deletes the link
(ON DELETE CASCADE), not the comparison: it then reports itself out of date
("paper_removed"), and its snapshot still shows what was compared.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Table, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin

paper_comparison_papers = Table(
    "paper_comparison_papers",
    Base.metadata,
    Column("comparison_id", ForeignKey("paper_comparisons.id", ondelete="CASCADE"), primary_key=True),
    Column("paper_id", ForeignKey("papers.id", ondelete="CASCADE"), primary_key=True, index=True),
    Column("position", Integer, nullable=False),  # 0 = paper A, 1 = paper B, …
)


class PaperComparison(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "paper_comparisons"
    # Also serves owner-only queries: the index leads with owner_id.
    __table_args__ = (UniqueConstraint("owner_id", "paper_set", name="uq_paper_comparisons_owner_id_paper_set"),)

    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # The compared papers' ids, sorted and comma-joined: the same set in any order is one comparison.
    paper_set: Mapped[str] = mapped_column(String(200))

    comparator_version: Mapped[int] = mapped_column(Integer)
    model: Mapped[str] = mapped_column(String(200))
    result: Mapped[dict[str, Any]] = mapped_column(JSONB)
    passages: Mapped[dict[str, Any]] = mapped_column(JSONB)
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
