"""Shared test setup (pytest loads conftest.py automatically).

- `client`: a TestClient that calls the app in-process (no server, no port).
- `@pytest.mark.db`: marks tests that need PostgreSQL. If the database isn't
  reachable, they're skipped with a hint, and every other test still runs.
"""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app.db.session import engine
from app.main import app


def _database_is_reachable() -> bool:
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return True
    except OperationalError:
        return False


def pytest_configure(config: pytest.Config) -> None:
    config.addinivalue_line("markers", "db: test needs a running PostgreSQL database")


def pytest_collection_modifyitems(config: pytest.Config, items: list[pytest.Item]) -> None:
    if _database_is_reachable():
        return
    skip = pytest.mark.skip(reason="PostgreSQL not reachable (start it with .\\scripts\\db.ps1 start)")
    for item in items:
        if "db" in item.keywords:
            item.add_marker(skip)


@pytest.fixture
def client() -> Iterator[TestClient]:
    yield TestClient(app)
    app.dependency_overrides.clear()  # undo any per-test dependency overrides
