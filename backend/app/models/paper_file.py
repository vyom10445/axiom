"""The `paper_files` table: the stored PDF behind a paper.

Kept apart from `papers` on purpose. A paper is a bibliographic record and may have
no file at all (imported by DOI, arXiv id or BibTeX). The file is a stored artifact
with its own facts: where its bytes are, how big they are, their hash, and (later)
the state of text extraction and embedding. A paper has at most one file for now
(`paper_id` is unique); relaxing that later (supplementary material, new versions)
means dropping one constraint, not moving columns out of `papers`.
"""

import uuid
from typing import TYPE_CHECKING

from sqlalchemy import BigInteger, CheckConstraint, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin

if TYPE_CHECKING:
    from app.models.paper import Paper


class PaperFile(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "paper_files"
    __table_args__ = (
        # Duplicate detection: the same bytes can't be uploaded twice into one user's
        # Library, whatever the file is called. Two users may each upload the same PDF.
        # The service checks first for a friendly message; this constraint is what
        # actually holds when two identical uploads race.
        UniqueConstraint("owner_id", "sha256", name="uq_paper_files_owner_id_sha256"),
        CheckConstraint("size_bytes > 0", name="size_positive"),
        CheckConstraint("sha256 ~ '^[0-9a-f]{64}$'", name="sha256_hex"),
    )

    # unique=True: one file per paper (and its index serves "the file of paper X").
    paper_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("papers.id", ondelete="CASCADE"), unique=True)
    # Duplicates the paper's owner so the duplicate-detection constraint above can
    # include it (a UNIQUE constraint can't reach into another table).
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # Server-generated relative path inside the storage root (app/storage). Never a
    # client filename, never an absolute path. Not exposed by the API.
    storage_key: Mapped[str] = mapped_column(String(255), unique=True)
    # The name the user's file had, sanitized; shown in the UI and used as the
    # download name. Display only: it plays no part in where the file is stored.
    original_filename: Mapped[str] = mapped_column(String(255))
    content_type: Mapped[str] = mapped_column(String(100))  # what we serve, after validation
    size_bytes: Mapped[int] = mapped_column(BigInteger)
    sha256: Mapped[str] = mapped_column(String(64))

    paper: Mapped["Paper"] = relationship(back_populates="file")

    def __repr__(self) -> str:
        return f"<PaperFile {self.original_filename!r} {self.size_bytes} B>"
