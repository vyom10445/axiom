"""File storage: where uploaded bytes live (the file-system counterpart of app/db).

Services save and open files through `LocalFileStorage`, never with raw paths, so
switching to object storage (S3, GCS, Azure Blob) later replaces this package and
nothing above it. See docs/ARCHITECTURE.md §6.6.
"""

from app.storage.local import LocalFileStorage, StoredFile

__all__ = ["LocalFileStorage", "StoredFile"]
