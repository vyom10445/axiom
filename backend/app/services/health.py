"""Health service: inspects the database.

Services hold the application's logic and talk to the database through the
Session they're given. They know nothing about HTTP (no status codes, no
HTTPException), so the same function can be called from a route, a background
job, a CLI command or a test.
"""

from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.orm import Session


@dataclass(frozen=True)
class DatabaseStatus:
    postgres_version: str
    pgvector_version: str | None


def get_database_status(db: Session) -> DatabaseStatus:
    """Query the server version and the installed pgvector version.

    Raises sqlalchemy.exc.SQLAlchemyError if the database is unreachable;
    the caller decides how to report that.
    """
    postgres_version = db.execute(text("SELECT current_setting('server_version')")).scalar_one()
    pgvector_version = db.execute(
        text("SELECT extversion FROM pg_extension WHERE extname = 'vector'")
    ).scalar_one_or_none()
    return DatabaseStatus(postgres_version=postgres_version, pgvector_version=pgvector_version)
