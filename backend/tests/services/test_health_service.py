"""Services are tested directly: no HTTP, no TestClient, just a Session in and a result out."""

import pytest
from sqlalchemy.exc import SQLAlchemyError

from app.db.session import SessionLocal
from app.services.health import DatabaseStatus, get_database_status
from tests.fakes import BrokenSession


@pytest.mark.db
def test_get_database_status_reads_versions() -> None:
    with SessionLocal() as db:
        status = get_database_status(db)

    assert isinstance(status, DatabaseStatus)
    assert status.postgres_version.split(".")[0].isdigit()
    assert status.pgvector_version is not None


def test_service_raises_database_errors_instead_of_http_errors() -> None:
    # The service knows nothing about HTTP: it lets the database error
    # propagate, and the route decides that this means "503".
    with pytest.raises(SQLAlchemyError):
        get_database_status(BrokenSession())  # type: ignore[arg-type]
