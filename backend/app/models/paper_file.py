"""The `paper_files` table: the stored PDF behind a paper.

Kept apart from `papers` on purpose. A paper is a bibliographic record and may have
no file at all (imported by DOI, arXiv id or BibTeX). The file is a stored artifact
with its own facts: where its bytes are, how big they are, their hash, and the
state of text extraction (Session 2.5) and of embedding generation (Session 3.3). A paper has at most one file for now
(`paper_id` is unique); relaxing that later (supplementary material, new versions)
means dropping one constraint, not moving columns out of `papers`.

Processing lifecycle (services/paper_processing.py):

    uploaded ──claim──▶ processing ──▶ completed   (pages + extracted_metadata saved)
        ▲                    │
        └──── retry ─────────┴──────▶ failed      (processing_error_code says why)

The extracted text lives in `paper_pages` (one row per page); passages for
retrieval in `paper_chunks` (Session 3.2), rebuilt whenever the pages are.

Embedding lifecycle (services/paper_embedding.py), once a file has chunks:
    pending ──claim──▶ processing ──▶ completed   (every chunk has a vector)
       ▲                   │
       └──── retry ────────┴──────▶ failed      (embedding_error_code says why)
NULL: nothing to embed (not extracted yet, or no chunks). Rebuilding the chunks sets
it back to 'pending' (their vectors were deleted with them).
"""

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin

if TYPE_CHECKING:
    from app.models.paper import Paper
    from app.models.paper_page import PaperPage

PROCESSING_STATUSES = ("uploaded", "processing", "completed", "failed")
EMBEDDING_STATUSES = ("pending", "processing", "completed", "failed")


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
        CheckConstraint(
            "processing_status IN ('uploaded', 'processing', 'completed', 'failed')", name="processing_status_valid"
        ),
        # A failure always says why, and only a failure has an error code.
        CheckConstraint(
            "(processing_status = 'failed') = (processing_error_code IS NOT NULL)", name="error_code_iff_failed"
        ),
        CheckConstraint(
            "embedding_status IN ('pending', 'processing', 'completed', 'failed')", name="embedding_status_valid"
        ),
        # coalesce: a NULL status (nothing to embed) must not carry an error code either.
        CheckConstraint(
            "coalesce(embedding_status = 'failed', false) = (embedding_error_code IS NOT NULL)",
            name="embedding_error_code_iff_failed",
        ),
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

    # --- text extraction (Session 2.5) ---
    # server_default: existing rows (uploaded before extraction existed) start as 'uploaded'.
    processing_status: Mapped[str] = mapped_column(String(20), server_default="uploaded")
    processing_error_code: Mapped[str | None] = mapped_column(String(50))  # machine-readable, e.g. "encrypted"
    processing_error: Mapped[str | None] = mapped_column(Text)  # safe to show the user; never a traceback
    processing_attempts: Mapped[int] = mapped_column(Integer, server_default="0")
    processing_started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    page_count: Mapped[int | None] = mapped_column(Integer)
    # What the extractor found, each field with its source and confidence, plus
    # warnings and the extractor version (services/pdf_extraction.py). JSONB because
    # it's a self-describing document read as a whole, whose shape grows with the
    # pipeline; the *accepted* values are copied into `papers` columns.
    extracted_metadata: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    # --- chunking (Session 3.2) ---
    # How the current chunks were made: {"version", "tokenizer", "chunk_size", "overlap",
    # "min_tokens", "chunk_count"}, or {"error": ...} if chunking failed. NULL: never
    # chunked (extracted before chunking existed, or not completed). Comparing it with
    # the current settings finds files to re-chunk (app/commands/rechunk.py).
    chunking: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    # --- embeddings (Session 3.3) ---
    embedding_status: Mapped[str | None] = mapped_column(String(20))
    embedding_error_code: Mapped[str | None] = mapped_column(String(50))  # e.g. "model_unavailable"
    embedding_error: Mapped[str | None] = mapped_column(Text)  # safe to show the user
    embedding_attempts: Mapped[int] = mapped_column(Integer, server_default="0")  # the lease, as for extraction
    embedding_started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # refreshed per batch
    embedded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The model (name@revision) that made this file's vectors. Vectors from different
    # models aren't comparable, so a file whose model isn't the current one is re-embedded.
    embedding_model: Mapped[str | None] = mapped_column(String(200))

    paper: Mapped["Paper"] = relationship(back_populates="file")
    # cascade: same reason as Paper.file (loaded pages are deleted, not orphaned).
    pages: Mapped[list["PaperPage"]] = relationship(
        back_populates="paper_file",
        cascade="all, delete-orphan",
        order_by="PaperPage.page_number",
        passive_deletes=True,
    )

    def __repr__(self) -> str:
        return f"<PaperFile {self.original_filename!r} {self.size_bytes} B>"
