"""File storage: where uploaded bytes live (the file-system counterpart of app/db).

Services save and open files through `LocalFileStorage`, never with raw paths.
`DatabaseFileStorage` is one that keeps them in PostgreSQL (FILE_STORAGE=database); services
can't tell the difference. See docs/ARCHITECTURE.md §6.6.
"""

from app.storage.database import DatabaseFileStorage
from app.storage.local import LocalFileStorage, StoredFile

__all__ = ["DatabaseFileStorage", "LocalFileStorage", "StoredFile"]
