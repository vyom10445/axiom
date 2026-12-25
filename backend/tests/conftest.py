"""Shared test setup (pytest loads conftest.py automatically).

- `client`: a TestClient that calls the app in-process (no server, no port).
- `@pytest.mark.db`: marks tests that need PostgreSQL. If the server isn't
  reachable, they're skipped with a hint, and every other test still runs.
  They use their own database, created and migrated here (tests/database.py).
- `db_session`: a real Session inside a transaction that is rolled back after the test.
- `db_client`: a TestClient whose requests use `db_session` (API tests that write).
  Its embedder, LLM and research sources are fakes (`fake_embedder`, `fake_llm`,
  `fake_discovery`): API tests never load the model or call the network.
  Background tasks (text extraction) use it too, and TestClient runs them before
  `client.post(...)` returns, so a test sees their result on its next request.
  It is already signed in, as the user in the X-Test-User header (tests/identity.py).
- `auth_client`: the same with real authentication: no cookie, no user.
"""

import uuid
from collections.abc import Iterator
from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from tests.database import prepare_test_database, use_test_database

use_test_database()  # before the app imports below: app.db.session builds its engine when imported

# ruff: noqa: E402
from app.api.deps import get_discovery, get_embedder, get_llm, get_session_scope, get_throttle
from app.api.identity import get_current_user
from app.db.session import engine, get_db
from app.main import app
from app.models import User
from app.services.discovery import Discovery, TTLCache
from app.services.throttle import Throttle
from tests.fakes import FakeEmbedder, FakeLLM, FakeSource
from tests.identity import current_test_user

ORIGIN = {"Origin": "http://localhost:5173"}  # what a browser sends from the frontend; writes need it


def pytest_configure(config: pytest.Config) -> None:
    config.addinivalue_line("markers", "db: test needs a running PostgreSQL database")


def pytest_collection_modifyitems(config: pytest.Config, items: list[pytest.Item]) -> None:
    db_items = [item for item in items if "db" in item.keywords]
    if not db_items or prepare_test_database():
        return
    skip = pytest.mark.skip(reason="PostgreSQL not reachable (start it with .\\scripts\\db.ps1 start)")
    for item in db_items:
        item.add_marker(skip)


@pytest.fixture
def db_session() -> Iterator[Session]:
    """A session whose work is always rolled back: tests can write freely and leave no rows.

    The outer transaction is opened on the connection; the session joins it with
    "create_savepoint", so even a test's own `session.commit()` only releases a
    SAVEPOINT. The final rollback discards everything.
    """
    connection = engine.connect()
    transaction = connection.begin()
    session = Session(bind=connection, join_transaction_mode="create_savepoint")
    try:
        yield session
    finally:
        session.close()
        transaction.rollback()
        connection.close()


@pytest.fixture
def fake_embedder() -> FakeEmbedder:
    return FakeEmbedder()


@pytest.fixture
def fake_llm() -> FakeLLM:
    return FakeLLM()


@pytest.fixture
def fake_discovery() -> Discovery:
    """OpenAlex and arXiv replaced by FakeSources (`.sources["openalex"].records = [...]`)."""
    return Discovery(
        sources={"openalex": FakeSource("openalex"), "arxiv": FakeSource("arxiv", frozenset({"relevance", "newest"}))},
        cache=TTLCache(600),
    )


@pytest.fixture
def auth_client(
    db_session: Session, fake_embedder: FakeEmbedder, fake_llm: FakeLLM, fake_discovery: Discovery
) -> Iterator[TestClient]:
    """A TestClient on `db_session` (API writes are rolled back too), with real authentication."""

    @contextmanager
    def test_session_scope() -> Iterator[Session]:
        yield db_session  # not closed here: the db_session fixture owns it

    app.dependency_overrides[get_db] = lambda: db_session
    app.dependency_overrides[get_session_scope] = lambda: test_session_scope
    # Never the real model in API tests: a fast, deterministic fake (tests/fakes.py).
    app.dependency_overrides[get_embedder] = lambda: fake_embedder
    # Never the real LLM either: no network, no quota (FakeLLM records what it was sent).
    app.dependency_overrides[get_llm] = lambda: fake_llm
    # Nor OpenAlex or arXiv: their budgets and terms aren't for tests.
    app.dependency_overrides[get_discovery] = lambda: fake_discovery
    throttle = Throttle()  # its own counts, so tests don't use up each other's attempts
    app.dependency_overrides[get_throttle] = lambda: throttle
    yield TestClient(app, headers=ORIGIN)
    app.dependency_overrides.clear()


@pytest.fixture
def db_client(auth_client: TestClient) -> TestClient:
    """`auth_client`, already signed in: for tests that aren't about signing in."""
    app.dependency_overrides[get_current_user] = current_test_user
    return auth_client


@pytest.fixture
def client() -> Iterator[TestClient]:
    yield TestClient(app, headers=ORIGIN)
    app.dependency_overrides.clear()  # undo any per-test dependency overrides


@pytest.fixture
def signed_in_client(client: TestClient) -> TestClient:
    """`client` as some signed-in user, without a database: for requests refused before any query."""
    app.dependency_overrides[get_current_user] = lambda: User(id=uuid.uuid7(), email="tester@example.org", display_name="Tester")
    return client
