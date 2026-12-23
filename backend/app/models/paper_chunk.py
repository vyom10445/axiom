"""The `paper_chunks` table: passages of a paper's extracted text, for retrieval.

Made by services/chunking.py from `paper_pages` (never the other way round: pages
are the source text and are never changed by chunking). Each chunk's embedding
(Session 3.3, services/embeddings.py) is stored on its row, next to the text it
represents: when chunks are rebuilt, their old vectors go with them, so a vector can
never describe text that no longer exists.

Every chunk says where it came from: its start and end as (page number, character
offset into that page's text). A chunk can span a page break (a sentence that
continues on the next page). With these, an answer can cite "p. 4" and the Reader
can highlight the exact passage.

Integrity, enforced by the database:
  * Primary key (paper_file_id, chunk_index): one chunk per position per file, so
    re-chunking must replace rows (services/paper_processing.py deletes and
    re-inserts them in one transaction) and can never duplicate them.
  * Two composite foreign keys, (paper_file_id, start_page) and (paper_file_id,
    end_page) → paper_pages, ON DELETE CASCADE: a chunk can only point at pages that
    exist, and when a file's pages are deleted (re-extraction, failure, deleting the
    paper) its chunks go with them. Chunks can never outlive their source text.
"""

import uuid

from pgvector.sqlalchemy import Vector
from sqlalchemy import CheckConstraint, ForeignKeyConstraint, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

# The embedding model's output size: 384 for BAAI/bge-small-en-v1.5 (services/embeddings.py,
# which refuses to run a model with any other size). The column type is vector(384), so
# PostgreSQL rejects a vector of another size. Changing the model to one of another
# size is a deliberate decision: a migration that changes this column, and re-embedding
# every chunk (docs/ARCHITECTURE.md §6.9). It is never a configuration switch.
EMBEDDING_DIMENSION = 384


class PaperChunk(Base):
    __tablename__ = "paper_chunks"
    __table_args__ = (
        ForeignKeyConstraint(
            ["paper_file_id", "start_page"],
            ["paper_pages.paper_file_id", "paper_pages.page_number"],
            ondelete="CASCADE",
            name="fk_paper_chunks_start_page_paper_pages",
        ),
        ForeignKeyConstraint(
            ["paper_file_id", "end_page"],
            ["paper_pages.paper_file_id", "paper_pages.page_number"],
            ondelete="CASCADE",
            name="fk_paper_chunks_end_page_paper_pages",
        ),
        CheckConstraint("chunk_index >= 0", name="chunk_index_non_negative"),
        CheckConstraint("token_count > 0", name="token_count_positive"),
        CheckConstraint("btrim(text) <> ''", name="text_not_blank"),
        CheckConstraint("start_offset >= 0 AND end_offset > 0", name="offsets_valid"),
        # The end comes after the start (on a later page, or later on the same page).
        CheckConstraint(
            "end_page > start_page OR (end_page = start_page AND end_offset > start_offset)", name="end_after_start"
        ),
    )

    paper_file_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    chunk_index: Mapped[int] = mapped_column(Integer, primary_key=True)  # 0-based, in reading order
    text: Mapped[str] = mapped_column(Text)  # whitespace-normalized; running headers removed
    token_count: Mapped[int] = mapped_column(Integer)  # approximate tokens (chunking.count_tokens)
    start_page: Mapped[int] = mapped_column(Integer)  # 1-based, as paper_pages.page_number
    start_offset: Mapped[int] = mapped_column(Integer)  # into that page's text
    end_page: Mapped[int] = mapped_column(Integer)
    end_offset: Mapped[int] = mapped_column(Integer)  # exclusive
    # The heading the chunk falls under ("3.2 Attention", "References"), when found.
    section: Mapped[str | None] = mapped_column(String(300))
    # The chunk's text as a unit vector (length 1), so cosine similarity is a dot
    # product. NULL until embedded; paper_files.embedding_status tracks the progress.
    # deferred: 384 floats per row are loaded only when asked for.
    embedding: Mapped[list[float] | None] = mapped_column(Vector(EMBEDDING_DIMENSION), deferred=True)

    def __repr__(self) -> str:
        return f"<PaperChunk {self.chunk_index} p{self.start_page}-{self.end_page} ({self.token_count} tokens)>"
