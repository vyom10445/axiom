"""Backend entry point: builds the FastAPI application.

Run in development (from backend/):
    uv run uvicorn app.main:app --reload --port 8000
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.config import get_settings
from app.routers import health


def create_app() -> FastAPI:
    settings = get_settings()
    is_production = settings.app_env == "production"

    app = FastAPI(
        title="Axiom API",
        version=__version__,
        # Interactive API docs are handy in development; don't publish them in production.
        docs_url=None if is_production else "/docs",
        redoc_url=None,
        openapi_url=None if is_production else "/openapi.json",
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

    # All API routes live under /api.
    app.include_router(health.router, prefix="/api")

    return app


app = create_app()
