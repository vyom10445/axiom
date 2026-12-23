"""Shared FastAPI dependencies, as reusable type aliases.

Writing `db: DbSession` in a route is the same as
`db: Annotated[Session, Depends(get_db)]`, just shorter and consistent everywhere.
`CurrentUser` is the acting user. Today it comes from the development-only
identity (app/api/dev_identity.py); when authentication exists, only the function
behind this alias changes, and no route has to.
`StorageDep` is the private file storage, rooted at STORAGE_DIR; tests swap it for
one in a temporary directory. `SessionScopeDep` is the session factory that
background tasks use; tests swap it so background work joins the test transaction.
`EmbedderDep` is the process-wide embedding model (loaded on first use); tests swap
it for a fast, deterministic fake.
"""

from collections.abc import Callable
from contextlib import AbstractContextManager
from functools import cache
from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import Session

from app.api.dev_identity import get_current_user
from app.core.config import Settings, get_settings
from app.db.session import get_db, session_scope
from app.models import User
from app.services.embeddings import Embedder, SentenceTransformerEmbedder
from app.storage import LocalFileStorage

DbSession = Annotated[Session, Depends(get_db)]
SettingsDep = Annotated[Settings, Depends(get_settings)]
CurrentUser = Annotated[User, Depends(get_current_user)]


def get_storage(settings: SettingsDep) -> LocalFileStorage:
    return LocalFileStorage(settings.storage_dir)


StorageDep = Annotated[LocalFileStorage, Depends(get_storage)]


def get_session_scope() -> Callable[[], AbstractContextManager[Session]]:
    return session_scope


SessionScopeDep = Annotated[Callable[[], AbstractContextManager[Session]], Depends(get_session_scope)]


@cache  # one model per process: loading it takes seconds and ~130 MB of memory
def _embedder(batch_size: int, threads: int) -> SentenceTransformerEmbedder:
    return SentenceTransformerEmbedder(batch_size=batch_size, threads=threads)


def get_embedder(settings: SettingsDep) -> Embedder:
    return _embedder(settings.embedding_batch_size, settings.embedding_threads)


EmbedderDep = Annotated[Embedder, Depends(get_embedder)]
