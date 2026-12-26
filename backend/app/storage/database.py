"""File storage in PostgreSQL, for hosts whose disk is emptied at every restart.

The database keeps the files; the local directory only holds copies. `path_of` fetches a
missing copy, so everything that needs a real file (text extraction, answering a PDF
viewer's Range requests) works as it does with the disk.
"""

import os
import uuid
from collections.abc import Callable, Iterable
from contextlib import AbstractContextManager
from pathlib import Path

from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session

from app.models import StoredFilePart
from app.storage.local import LocalFileStorage, StoredFile

PART_BYTES = 1024 * 1024


class DatabaseFileStorage(LocalFileStorage):
    def __init__(self, root: Path, session_scope: Callable[[], AbstractContextManager[Session]]) -> None:
        super().__init__(root)
        self._session_scope = session_scope

    def save_new(self, chunks: Iterable[bytes], *, folder: str, suffix: str) -> StoredFile:
        # To the disk first: validation happens while the bytes stream through.
        stored = super().save_new(chunks, folder=folder, suffix=suffix)
        path = super().path_of(stored.key)
        try:
            with self._session_scope() as db, path.open("rb") as file:
                part = 0
                while content := file.read(PART_BYTES):
                    db.execute(insert(StoredFilePart).values(key=stored.key, part=part, content=content))
                    part += 1
                db.commit()  # one transaction: all parts or none
        except BaseException:
            path.unlink(missing_ok=True)
            raise
        return stored

    def path_of(self, key: str) -> Path:
        """The local copy, fetched if it's missing. If the database doesn't have the file
        either, the path of a file that doesn't exist, as with the disk."""
        path = super().path_of(key)
        if path.is_file():  # a key's bytes never change, so a copy is never out of date
            return path
        path.parent.mkdir(parents=True, exist_ok=True)
        # Written under another name, then renamed in one step: nobody sees half a file.
        partial = path.with_name(f"{path.name}.{uuid.uuid4().hex}.part")
        try:
            with self._session_scope() as db, partial.open("xb") as file:
                part = 0
                while (content := db.scalar(select(StoredFilePart.content).filter_by(key=key, part=part))) is not None:
                    file.write(content)
                    part += 1
            if part:
                os.replace(partial, path)
        finally:
            partial.unlink(missing_ok=True)
        return path

    def delete(self, key: str) -> None:
        super().path_of(key).unlink(missing_ok=True)
        with self._session_scope() as db:
            db.execute(delete(StoredFilePart).where(StoredFilePart.key == key))
            db.commit()
