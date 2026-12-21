"""The `paper_pages` table: the text of one page of a stored PDF.

Page-level rows rather than one big text column:
  * Citations need page numbers ("p. 4"), and the Reader shows text page by page.
  * Chunking for embeddings (later) starts from pages, so it can keep page numbers.
  * The full text is just the pages in order; storing it a second time would
    double the size of the largest data in the database.

The composite primary key (paper_file_id, page_number) is what makes re-extraction
safe: a page can exist only once per file, so a retry must *replace* the pages
(services/paper_processing.py deletes and re-inserts them in one transaction)
and can never duplicate them.
"""

import uuid
from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, ForeignKey, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.paper_file import PaperFile


class PaperPage(Base):
    __tablename__ = "paper_pages"
    __table_args__ = (CheckConstraint("page_number >= 1", name="page_number_positive"),)

    paper_file_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("paper_files.id", ondelete="CASCADE"), primary_key=True
    )
    page_number: Mapped[int] = mapped_column(primary_key=True)  # 1-based, as people count pages
    # '' for a page without extractable text (blank, or an image such as a scan).
    text: Mapped[str] = mapped_column(Text)

    paper_file: Mapped["PaperFile"] = relationship(back_populates="pages")

    def __repr__(self) -> str:
        return f"<PaperPage {self.page_number} ({len(self.text)} chars)>"
