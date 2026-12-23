"""The `papers` table: one row per source in a user's Research Library.

This is the minimum metadata every module needs to identify and show a paper.
The uploaded PDF, if any, is a separate row in `paper_files` (see paper_file.py);
its extracted text is in `paper_pages`. Deferred to the sessions that build them:
reading status, tags and collections (Library), text chunks and embeddings
(ingestion), normalized authors and citations (Research Graph).
"""

import uuid
from typing import TYPE_CHECKING

from sqlalchemy import ARRAY, CheckConstraint, ForeignKey, SmallInteger, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin
from app.models.workspace import workspace_papers

if TYPE_CHECKING:
    from app.models.paper_file import PaperFile
    from app.models.user import User
    from app.models.workspace import Workspace


class Paper(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "papers"
    __table_args__ = (
        # Duplicate detection, per user: the same DOI or arXiv id can't be imported twice
        # into one Library (two users may each have their own copy). PostgreSQL treats
        # NULLs as distinct in UNIQUE constraints, so papers without a DOI never collide.
        # The service layer normalizes ids (lowercase DOI, no "https://doi.org/") before
        # saving; the constraint is the last line of defence.
        # Both indexes start with owner_id, so they also serve "all papers of user X".
        UniqueConstraint("owner_id", "doi", name="uq_papers_owner_id_doi"),
        UniqueConstraint("owner_id", "arxiv_id", name="uq_papers_owner_id_arxiv_id"),
        # OpenAlex's work id (W2626778328), set when a paper is saved from Research
        # Discovery: the identifier for works that have neither a DOI nor an arXiv id.
        UniqueConstraint("owner_id", "openalex_id", name="uq_papers_owner_id_openalex_id"),
        CheckConstraint("btrim(title) <> ''", name="title_not_blank"),
        CheckConstraint("publication_year BETWEEN 1000 AND 2100", name="publication_year_range"),
    )

    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(Text)
    # Author names in byline order. A plain array is enough to display and search
    # them; author identity (one row per person, linked across papers) comes
    # with the Research Graph. The server default '{}' means "no authors", never NULL.
    authors: Mapped[list[str]] = mapped_column(ARRAY(Text), server_default="{}")
    abstract: Mapped[str | None] = mapped_column(Text)
    publication_year: Mapped[int | None] = mapped_column(SmallInteger)
    venue: Mapped[str | None] = mapped_column(String(300))  # journal or conference
    doi: Mapped[str | None] = mapped_column(String(255))
    arxiv_id: Mapped[str | None] = mapped_column(String(50))
    openalex_id: Mapped[str | None] = mapped_column(String(20))
    url: Mapped[str | None] = mapped_column(String(2048))
    # Where each bibliographic field's value came from: "user", "filename" (derived at
    # upload), an extraction source ("pdf_metadata", "pdf_layout", "pdf_text"), or the
    # research source it was saved from ("openalex", "arxiv"; services/discovery.py).
    # Extraction may only replace values it (or the filename) produced, never a user's
    # or a source record's. A field with no entry and a non-empty value is treated as the user's.
    metadata_sources: Mapped[dict[str, str]] = mapped_column(JSONB, server_default="{}")

    owner: Mapped["User"] = relationship(back_populates="papers")
    workspaces: Mapped[list["Workspace"]] = relationship(
        secondary=workspace_papers, back_populates="papers", passive_deletes=True
    )
    # The stored PDF (None for papers without one). Deleting the paper deletes this
    # row, but not the bytes on disk (services/papers.delete_paper does that).
    # cascade="all, delete-orphan": if the file row is loaded when the paper is
    # deleted, the ORM deletes it too. Without it SQLAlchemy would first set the
    # loaded child's paper_id to NULL (its default for a removed parent), which the
    # NOT NULL column refuses. passive_deletes: if it isn't loaded, don't load it
    # just to delete it; the database's ON DELETE CASCADE does that.
    file: Mapped["PaperFile | None"] = relationship(
        back_populates="paper", cascade="all, delete-orphan", passive_deletes=True
    )

    @property
    def workspace_ids(self) -> list[uuid.UUID]:
        """Ids of the linked workspaces (read by the API schema; loads the relationship)."""
        return [workspace.id for workspace in self.workspaces]

    def __repr__(self) -> str:
        return f"<Paper {self.title[:40]!r}>"
