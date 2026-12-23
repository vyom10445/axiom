"""paper_analyses: the structured analysis of one paper (Session 3.8, docs/ARCHITECTURE.md §6.14).

One current analysis per paper (`paper_id` is unique): generating again replaces it,
and a failed attempt leaves the previous one in place. The row is self-contained, so
it can be reused (shown again, compared across papers) without the model:

    result    the validated analysis: ten sections, each item with its evidence status
    passages  a snapshot of the passages the model was given, numbered as the items cite
              them, with their pages and offsets (still readable if the paper is re-chunked)

`analyzer_version`, `paper_file_id` and `generated_at` tell whether it's out of date:
the analyzer changed, or the paper's text was extracted again after it was made.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin


class PaperAnalysis(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "paper_analyses"

    paper_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("papers.id", ondelete="CASCADE"), unique=True)
    # Denormalized from the paper, so user-owned queries filter on it directly (as on paper_files).
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    # The file it was made from. SET NULL: replacing the file doesn't delete the analysis,
    # it makes it stale.
    paper_file_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("paper_files.id", ondelete="SET NULL"))

    analyzer_version: Mapped[int] = mapped_column(Integer)
    model: Mapped[str] = mapped_column(String(200))  # the LLM version that wrote it
    embedding_model: Mapped[str] = mapped_column(String(200))  # what retrieved its passages
    result: Mapped[dict[str, Any]] = mapped_column(JSONB)
    passages: Mapped[list[dict[str, Any]]] = mapped_column(JSONB)
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
