"""Backend entry point: builds the FastAPI application.

Run in development (from backend/):
    uv run uvicorn app.main:app --reload --port 8000
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api.caching import PrivateResponsesMiddleware
from app.api.errors import install_error_handlers
from app.api.identity import TrustedOriginMiddleware
from app.api.router import API_V1_PREFIX, api_router
from app.core.config import get_settings

# Default cap on any request body. JSON endpoints need far less than this; the PDF
# upload route raises its own limit (routes/papers.py). FastAPI counts bytes as they
# arrive (chunked uploads included) and answers 413 as soon as the cap is passed,
# before the body is parsed or spooled to disk.
DEFAULT_MAX_BODY_BYTES = 1024 * 1024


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
        max_body_size=DEFAULT_MAX_BODY_BYTES,
    )

    # The middleware added last runs first, so CORS wraps this one.
    app.add_middleware(TrustedOriginMiddleware, allowed_origins=settings.cors_origin_list)

    # CORS: tells browsers which other origins (e.g. the Vite dev server on
    # http://localhost:5173) may read responses from this API.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,  # the session cookie; safe only because the origins are listed, never "*"
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        # Range: the Reader's PDF renderer (pdf.js) asks for byte ranges of a PDF.
        allow_headers=["Content-Type", "Range"],
        # Cross-origin JavaScript sees only a few "safelisted" response headers. pdf.js
        # reads Accept-Ranges to learn that ranges work (otherwise it downloads the
        # whole file first) and Content-Range on the 206 answers.
        expose_headers=["Accept-Ranges", "Content-Range"],
    )

    app.add_middleware(PrivateResponsesMiddleware)  # last, so it sees refusals too

    install_error_handlers(app)  # domain errors from services → 401 / 404 / 409 / 413 / 415 / 422 / 503
    app.include_router(api_router)

    return app


app = create_app()
