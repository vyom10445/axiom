"""Shared FastAPI dependencies, as reusable type aliases.

Writing `db: DbSession` in a route is the same as
`db: Annotated[Session, Depends(get_db)]`, just shorter and consistent everywhere.
`CurrentUser` is the signed-in user, from the session cookie (app/api/identity.py); without
a valid session the request ends in a 401. `ThrottleDep` counts sign-in attempts.
`StorageDep` is the private file storage, rooted at STORAGE_DIR; tests swap it for
one in a temporary directory. `SessionScopeDep` is the session factory that
background tasks use; tests swap it so background work joins the test transaction.
`EmbedderDep` is the process-wide embedding model (loaded on first use); tests swap
it for a fast, deterministic fake. `LLMDep` is the process-wide language-model client
(services/llm.py); tests swap it for a fake that never calls the network.
`DiscoveryDep` is the process-wide set of research sources (OpenAlex, arXiv) and their
cache (services/discovery.py); tests swap it for sources with a mock transport.
"""

from collections.abc import Callable
from contextlib import AbstractContextManager
from functools import cache
from typing import Annotated

from fastapi import Depends
from pydantic import SecretStr
from sqlalchemy.orm import Session

from app.api.identity import get_current_user
from app.core.config import Settings, get_settings
from app.db.session import get_db, session_scope
from app.models import User
from app.services.ai_usage import MeteredLLM
from app.services.arxiv import ArxivClient
from app.services.discovery import Discovery, TTLCache
from app.services.embeddings import Embedder, OnnxEmbedder
from app.services.llm import GeminiClient, LLMClient
from app.services.openalex import OpenAlexClient
from app.services.throttle import Throttle
from app.storage import DatabaseFileStorage, LocalFileStorage

DbSession = Annotated[Session, Depends(get_db)]
SettingsDep = Annotated[Settings, Depends(get_settings)]
CurrentUser = Annotated[User, Depends(get_current_user)]


@cache  # one per process: attempts are counted across requests
def get_throttle() -> Throttle:
    return Throttle()


ThrottleDep = Annotated[Throttle, Depends(get_throttle)]


def get_session_scope() -> Callable[[], AbstractContextManager[Session]]:
    return session_scope


SessionScopeDep = Annotated[Callable[[], AbstractContextManager[Session]], Depends(get_session_scope)]


def get_storage(settings: SettingsDep, scope: SessionScopeDep) -> LocalFileStorage:
    if settings.file_storage == "database":
        return DatabaseFileStorage(settings.storage_dir, scope)
    return LocalFileStorage(settings.storage_dir)


StorageDep = Annotated[LocalFileStorage, Depends(get_storage)]


@cache  # one model per process: loading it takes seconds and ~130 MB of memory
def _embedder(batch_size: int, threads: int) -> OnnxEmbedder:
    return OnnxEmbedder(batch_size=batch_size, threads=threads)


def get_embedder(settings: SettingsDep) -> Embedder:
    return _embedder(settings.embedding_batch_size, settings.embedding_threads)


EmbedderDep = Annotated[Embedder, Depends(get_embedder)]


@cache  # one client per process and configuration: it keeps a pooled HTTPS connection
def _llm(
    api_key: SecretStr | None,
    model: str,
    timeout_seconds: float,
    max_retries: int,
    temperature: float,
    max_output_tokens: int,
    max_input_chars: int,
) -> GeminiClient:
    return GeminiClient(
        api_key=api_key,
        model=model,
        timeout_seconds=timeout_seconds,
        max_retries=max_retries,
        temperature=temperature,
        max_output_tokens=max_output_tokens,
        max_input_chars=max_input_chars,
    )


def get_llm(settings: SettingsDep) -> LLMClient:
    return _llm(
        settings.gemini_api_key,
        settings.llm_model,
        settings.llm_timeout_seconds,
        settings.llm_max_retries,
        settings.llm_temperature,
        settings.llm_max_output_tokens,
        settings.llm_max_input_chars,
    )


# The shared client itself, which counts nothing: only for reading its configuration.
SharedLLMDep = Annotated[LLMClient, Depends(get_llm)]


def get_metered_llm(llm: SharedLLMDep, user: CurrentUser, settings: SettingsDep, scope: SessionScopeDep) -> LLMClient:
    return MeteredLLM(llm, scope, user.id, settings.ai_daily_requests)


# What every feature uses: each request counts towards the user's daily limit.
LLMDep = Annotated[LLMClient, Depends(get_metered_llm)]


@cache  # one per process: the HTTP connections, arXiv's request spacing and the cache are shared
def _discovery(openalex_api_key: SecretStr | None, timeout_seconds: float, cache_seconds: int) -> Discovery:
    return Discovery(
        sources={
            "openalex": OpenAlexClient(api_key=openalex_api_key, timeout_seconds=timeout_seconds),
            "arxiv": ArxivClient(timeout_seconds=timeout_seconds),
        },
        cache=TTLCache(cache_seconds),
    )


def get_discovery(settings: SettingsDep) -> Discovery:
    return _discovery(settings.openalex_api_key, settings.discovery_timeout_seconds, settings.discovery_cache_seconds)


DiscoveryDep = Annotated[Discovery, Depends(get_discovery)]
