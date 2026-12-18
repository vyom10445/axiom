"""Translate domain errors (app/services/errors.py) into HTTP responses.

Registered once in create_app(), so routes don't need a try/except around every
service call, and the same error always produces the same status code:

    NotFoundError  → 404 Not Found
    ConflictError  → 409 Conflict

The body keeps FastAPI's {"detail": "..."} shape (schemas/common.ErrorResponse).
"""

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse

from app.services.errors import ConflictError, NotFoundError, ServiceError

STATUS_BY_ERROR: dict[type[ServiceError], int] = {
    NotFoundError: status.HTTP_404_NOT_FOUND,
    ConflictError: status.HTTP_409_CONFLICT,
}


def install_error_handlers(app: FastAPI) -> None:
    for error_class, status_code in STATUS_BY_ERROR.items():

        def handler(request: Request, error: Exception, status_code: int = status_code) -> JSONResponse:
            # status_code is bound as a default argument: a plain closure would see
            # the loop variable's *last* value in every handler.
            assert isinstance(error, ServiceError)
            return JSONResponse(status_code=status_code, content={"detail": error.message})

        app.add_exception_handler(error_class, handler)
