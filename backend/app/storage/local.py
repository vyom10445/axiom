"""Private file storage on the local disk.

Files are addressed by a **storage key**: a relative POSIX path that the server
generates, such as `pdfs/019b3c1e-....pdf`. The database stores the key, never an
absolute path, so the storage directory can be moved (or swapped for object
storage) without rewriting rows.

Safety rules this class enforces:
  * Names come from the server (`uuid7`), never from the client. A client filename
    like `../../app/main.py` or `CON.pdf` can't influence where bytes are written.
  * New files are opened with mode "xb" (exclusive create): the OS refuses if the
    file already exists, so an existing upload can never be overwritten.
  * A failed or rejected write deletes its partial file before the error propagates.
  * `path_of()` refuses any key that resolves outside the storage root, even if a
    tampered key reached the database.

This module knows nothing about PDFs, users or HTTP. Validation is the service's job.
"""

import hashlib
import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path, PurePosixPath


@dataclass(frozen=True)
class StoredFile:
    key: str  # relative POSIX path inside the storage root
    size_bytes: int
    sha256: str  # hex digest of the stored bytes


class LocalFileStorage:
    def __init__(self, root: Path) -> None:
        self.root = root.resolve()

    def save_new(self, chunks: Iterable[bytes], *, folder: str, suffix: str) -> StoredFile:
        """Write `chunks` to a new, uniquely named file under `folder`.

        `chunks` may raise mid-stream (for example when the service decides the file
        is too large): the partial file is removed and the exception propagates.
        Size and SHA-256 are computed while writing, so the bytes are read only once.
        """
        key = str(PurePosixPath(folder) / f"{uuid.uuid7()}{suffix}")
        path = self.path_of(key)
        path.parent.mkdir(parents=True, exist_ok=True)

        digest = hashlib.sha256()
        size = 0
        # Opened *outside* the try: if "xb" fails because the file exists, that file
        # belongs to someone else and the cleanup below must not delete it.
        out = path.open("xb")
        try:
            with out:
                for chunk in chunks:
                    out.write(chunk)
                    digest.update(chunk)
                    size += len(chunk)
        except BaseException:
            # BaseException, not Exception: also clean up if the worker is interrupted.
            path.unlink(missing_ok=True)
            raise
        return StoredFile(key=key, size_bytes=size, sha256=digest.hexdigest())

    def path_of(self, key: str) -> Path:
        """The absolute path for `key`. Raises ValueError for keys that escape the root."""
        relative = PurePosixPath(key)
        if relative.is_absolute() or not relative.parts or ".." in relative.parts:
            raise ValueError(f"Invalid storage key: {key!r}")
        path = (self.root / relative).resolve()
        if not path.is_relative_to(self.root):  # defence in depth (symlinks, drive letters)
            raise ValueError(f"Invalid storage key: {key!r}")
        return path

    def delete(self, key: str) -> None:
        """Remove a stored file. Deleting a file that is already gone is not an error."""
        self.path_of(key).unlink(missing_ok=True)
