"""Backend entry point: builds the FastAPI application.

Run in development (from backend/):
    uv run uvicorn app.main:app --reload --port 8000
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api.errors import install_error_handlers
from app.api.router import API_V1_PREFIX, api_router
from app.core.config import get_settings


def create_app() -> FastAPI:
    settings = get_settings()
    is_production = settings.app_env == "production"

    app = FastAPI(
        title="Axiom API",
        version=__version__,
        # Interactive API docs are handy in development; don't publish them in production.
        docs_url=None if is_production else "/docs",
        redoc_url=None,
        openapi_url=None if is_production else f"{API_V1_PREFIX}/openapi.json",
    )

    # CORS: tells browsers which other origins (e.g. the Vite dev server on
    # http://localhost:5173) may read responses from this API.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=False,  # no cookies/auth yet; enable deliberately when auth is designed
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Content-Type", "Authorization"],
    )

    install_error_handlers(app)  # domain errors from services → 404 / 409
    app.include_router(api_router)

    return app


app = create_app()
