import pytest
from fastapi.testclient import TestClient

from app.db.session import get_db
from app.main import app
from tests.fakes import BrokenSession


@pytest.mark.db
def test_db_health_reports_postgres_and_pgvector(client: TestClient) -> None:
    response = client.get("/api/v1/health/db")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["postgres_version"]
    assert body["pgvector_version"], "pgvector not installed: run `uv run alembic upgrade head`"


def test_db_health_returns_503_without_leaking_details(client: TestClient) -> None:
    app.dependency_overrides[get_db] = lambda: BrokenSession()

    response = client.get("/api/v1/health/db")

    assert response.status_code == 503
    assert response.json() == {"detail": "Database unavailable"}
    assert "simulated" not in response.text


def test_liveness_health_does_not_depend_on_database(client: TestClient) -> None:
    app.dependency_overrides[get_db] = lambda: BrokenSession()

    assert client.get("/api/v1/health").status_code == 200
