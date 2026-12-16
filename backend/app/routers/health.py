"""Health checks.

/api/health     - liveness: the API process is up. Never touches the database,
                  so it stays fast and answers even if the database is down.
/api/health/db  - database readiness: the API can open a session, run a query,
                  and see whether the pgvector extension is installed.
"""

import logging
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app import __version__
from app.config import Settings, get_settings
from app.db import get_db

logger = logging.getLogger(__name__)

router = APIRouter(tags=["health"])


class HealthResponse(BaseModel):
    status: Literal["ok"]
    service: str
    version: str
    environment: str


class DatabaseHealthResponse(BaseModel):
    status: Literal["ok"]
    postgres_version: str
    pgvector_version: str | None  # None = extension not installed (run migrations)


@router.get("/health", response_model=HealthResponse)
def health(settings: Annotated[Settings, Depends(get_settings)]) -> HealthResponse:
    return HealthResponse(
        status="ok",
        service="axiom-backend",
        version=__version__,
        environment=settings.app_env,
    )


@router.get("/health/db", response_model=DatabaseHealthResponse)
def database_health(db: Annotated[Session, Depends(get_db)]) -> DatabaseHealthResponse:
    try:
        postgres_version = db.execute(text("SELECT current_setting('server_version')")).scalar_one()
        pgvector_version = db.execute(
            text("SELECT extversion FROM pg_extension WHERE extname = 'vector'")
        ).scalar_one_or_none()
    except SQLAlchemyError:
        # Log the details server-side; give the client a generic message so
        # connection details never leak in an HTTP response.
        logger.exception("Database health check failed")
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Database unavailable")

    return DatabaseHealthResponse(
        status="ok",
        postgres_version=postgres_version,
        pgvector_version=pgvector_version,
    )
