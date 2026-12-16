import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.exc import OperationalError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.db import engine, get_db
from app.main import app

client = TestClient(app)


def database_is_reachable() -> bool:
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return True
    except OperationalError:
        return False


requires_db = pytest.mark.skipif(
    not database_is_reachable(),
    reason="PostgreSQL not reachable (start it with .\\scripts\\db.ps1 start)",
)


# --- Settings ---------------------------------------------------------------

def test_database_url_is_hidden_when_printed() -> None:
    settings = get_settings()
    password_free = "postgresql+psycopg://"
    assert password_free in settings.database_url.get_secret_value()
    assert "**********" in repr(settings.database_url)
    assert settings.database_url.get_secret_value() not in repr(settings)


def test_database_url_must_use_psycopg_driver() -> None:
    with pytest.raises(ValidationError, match="postgresql\\+psycopg://"):
        Settings(database_url="mysql://user:pw@localhost/db")


# --- Session dependency -----------------------------------------------------

@requires_db
def test_get_db_yields_a_working_session_and_closes_it() -> None:
    dependency = get_db()
    session = next(dependency)
    assert isinstance(session, Session)
    assert session.execute(text("SELECT 1")).scalar_one() == 1

    checked_out_before_close = engine.pool.checkedout()
    with pytest.raises(StopIteration):
        next(dependency)  # runs the `finally: session.close()` block
    assert engine.pool.checkedout() == checked_out_before_close - 1  # connection returned to pool


# --- /api/health/db ---------------------------------------------------------

@requires_db
def test_db_health_reports_postgres_and_pgvector() -> None:
    response = client.get("/api/health/db")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["postgres_version"]
    assert body["pgvector_version"], "pgvector not installed: run `uv run alembic upgrade head`"


class BrokenSession:
    """Stands in for a Session whose database connection fails."""

    def execute(self, *args: object, **kwargs: object) -> None:
        raise SQLAlchemyError("connection refused (simulated)")


def test_db_health_returns_503_without_leaking_details() -> None:
    app.dependency_overrides[get_db] = lambda: BrokenSession()
    try:
        response = client.get("/api/health/db")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 503
    assert response.json() == {"detail": "Database unavailable"}
    assert "simulated" not in response.text


def test_liveness_health_does_not_depend_on_database() -> None:
    app.dependency_overrides[get_db] = lambda: BrokenSession()
    try:
        response = client.get("/api/health")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
