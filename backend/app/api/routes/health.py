"""Health check routes.

GET /api/v1/health     - liveness: the API process is up. Never touches the
                         database, so it answers even if the database is down.
GET /api/v1/health/db  - readiness: the API can reach PostgreSQL; reports pgvector.

Routes stay thin: receive validated input (via dependencies), call a service,
translate the result or failure into HTTP. Logic lives in app/services/.
"""

import logging

from fastapi import APIRouter, HTTPException, status
from sqlalchemy.exc import SQLAlchemyError

from app import __version__
from app.api.deps import DbSession, SettingsDep
from app.schemas.common import ErrorResponse
from app.schemas.health import DatabaseHealthResponse, HealthResponse
from app.services import health as health_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/health", tags=["health"])


@router.get("", response_model=HealthResponse)
def health(settings: SettingsDep) -> HealthResponse:
    return HealthResponse(
        status="ok",
        service="axiom-backend",
        version=__version__,
        environment=settings.app_env,
    )


@router.get(
    "/db",
    response_model=DatabaseHealthResponse,
    responses={status.HTTP_503_SERVICE_UNAVAILABLE: {"model": ErrorResponse}},
)
def database_health(db: DbSession) -> DatabaseHealthResponse:
    try:
        result = health_service.get_database_status(db)
    except SQLAlchemyError:
        # Log the details server-side; give the client a generic message so
        # connection details never leak in an HTTP response.
        logger.exception("Database health check failed")
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Database unavailable")

    return DatabaseHealthResponse(
        status="ok",
        postgres_version=result.postgres_version,
        pgvector_version=result.pgvector_version,
    )
