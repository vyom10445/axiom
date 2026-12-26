"""The `stored_file_parts` table: the bytes of uploaded files, when FILE_STORAGE=database.

A file is several rows of at most 1 MiB, not one large value: PostgreSQL sends a value whole,
so a 20 MB PDF in one row would need several times that in the API's memory.
"""

from sqlalchemy import LargeBinary, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class StoredFilePart(Base):
    __tablename__ = "stored_file_parts"

    # The same key as paper_files.storage_key. No foreign key: storage knows nothing of papers,
    # and a file is saved before its paper's row exists.
    key: Mapped[str] = mapped_column(String(255), primary_key=True)
    part: Mapped[int] = mapped_column(primary_key=True)
    content: Mapped[bytes] = mapped_column(LargeBinary)
