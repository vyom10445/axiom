"""paper_openalex_records: what OpenAlex says about a Library paper (Session 4.6,
docs/ARCHITECTURE.md §6.18).

One row per paper, written when the user links their papers to OpenAlex (one free
lookup each, by the paper's OpenAlex id, DOI or arXiv DOI). The Research Graph reads it:

    topics            OpenAlex's topics for the work (its classifier's, with scores)
    keywords          OpenAlex's keywords: finer-grained concepts, with scores
    referenced_works  the OpenAlex ids of the works it cites (exact, from OpenAlex's index)

`status` is "found" or "not_found" (none of the paper's identifiers is in OpenAlex): a
paper that was looked up and not found isn't looked up again unless the user asks.
`matched_by` says which identifier found it. Nothing here is copied into `papers`:
these are OpenAlex's statements, shown as OpenAlex's.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import ARRAY, CheckConstraint, DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin


class PaperOpenAlexRecord(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "paper_openalex_records"
    __table_args__ = (
        CheckConstraint("status IN ('found', 'not_found')", name="status_valid"),
        CheckConstraint("(status = 'found') = (work_id IS NOT NULL)", name="work_id_when_found"),
    )

    paper_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("papers.id", ondelete="CASCADE"), unique=True)
    # Denormalized from the paper, so user-owned queries filter on it directly.
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(20))
    work_id: Mapped[str | None] = mapped_column(String(20))  # "W2626778328"
    matched_by: Mapped[str | None] = mapped_column(String(20))  # openalex_id | doi | arxiv_doi
    title: Mapped[str | None] = mapped_column(Text)  # OpenAlex's title, to show what was matched
    # [{"id": "T10181", "name": …, "score": 0.78, "subfield": …, "field": …}], OpenAlex's order
    topics: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, server_default="[]")
    # [{"id": "attention-mechanism", "name": "attention mechanism", "score": 0.89}]
    keywords: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, server_default="[]")
    referenced_works: Mapped[list[str]] = mapped_column(ARRAY(String(20)), server_default="{}")
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
