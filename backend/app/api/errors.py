"""Translate domain errors (app/services/errors.py) into HTTP responses.

Registered once in create_app(), so routes don't need a try/except around every
service call, and the same error always produces the same status code:

    NotSignedInError          → 401 Unauthorized, code `not_signed_in`
    InvalidCredentialsError   → 401 Unauthorized, code `invalid_credentials`
    InvalidInviteError        → 403 Forbidden, code `invalid_invite`
    TooManyAttemptsError      → 429 Too Many Requests + Retry-After
    NotFoundError             → 404 Not Found
    ConflictError             → 409 Conflict
    FileTooLargeError         → 413 Content Too Large
    UnsupportedFileTypeError  → 415 Unsupported Media Type
    InvalidFileError          → 422 Unprocessable Content (e.g. an empty file)
    InvalidRequestError       → 422 (valid alone, but not with what's stored)
    StorageError              → 503 Service Unavailable (cause logged, not sent)
    ModelUnavailableError     → 503 Service Unavailable (the embedding model)
    LLMError                  → by its code (STATUS_BY_LLM_CODE): 429 + Retry-After for
                                rate limits and quota, 503 for setup or outages, 502 for
                                unusable responses
    SourceError               → by its code (STATUS_BY_SOURCE_CODE): 429 + Retry-After,
                                503 down, 504 slow, 502 unreadable (OpenAlex, arXiv)
    RequestValidationError    → 422, FastAPI's own body, made safe to encode (see below)

Subclasses are listed before their base class: Starlette picks the handler by
walking the exception's class hierarchy (MRO), so the most specific one wins anyway,
but the table reads in the same order.

The body keeps FastAPI's {"detail": "..."} shape (schemas/common.ErrorResponse).
"""

import math

from fastapi import FastAPI, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.services.errors import (
    ConflictError,
    FileTooLargeError,
    InvalidCredentialsError,
    InvalidFileError,
    InvalidInviteError,
    InvalidRequestError,
    LLMError,
    ModelUnavailableError,
    NotFoundError,
    NotSignedInError,
    ServiceError,
    SourceError,
    StorageError,
    TooManyAttemptsError,
    UnsupportedFileTypeError,
)

STATUS_BY_ERROR: dict[type[ServiceError], int] = {
    NotFoundError: status.HTTP_404_NOT_FOUND,
    ConflictError: status.HTTP_409_CONFLICT,
    FileTooLargeError: status.HTTP_413_CONTENT_TOO_LARGE,
    UnsupportedFileTypeError: status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
    InvalidFileError: status.HTTP_422_UNPROCESSABLE_CONTENT,
    InvalidRequestError: status.HTTP_422_UNPROCESSABLE_CONTENT,
    StorageError: status.HTTP_503_SERVICE_UNAVAILABLE,
    ModelUnavailableError: status.HTTP_503_SERVICE_UNAVAILABLE,
}


# 429: the client should slow down. 503: the server can't do it now (its setup, or the
# provider is down). 502 Bad Gateway: the upstream provider answered, but unusably.
STATUS_BY_LLM_CODE: dict[str, int] = {
    "daily_limit_reached": status.HTTP_429_TOO_MANY_REQUESTS,
    "rate_limited": status.HTTP_429_TOO_MANY_REQUESTS,
    "quota_exhausted": status.HTTP_429_TOO_MANY_REQUESTS,
    "not_configured": status.HTTP_503_SERVICE_UNAVAILABLE,
    "auth_failed": status.HTTP_503_SERVICE_UNAVAILABLE,
    "model_not_found": status.HTTP_503_SERVICE_UNAVAILABLE,
    "unavailable": status.HTTP_503_SERVICE_UNAVAILABLE,
    "timeout": status.HTTP_503_SERVICE_UNAVAILABLE,
    "invalid_request": status.HTTP_502_BAD_GATEWAY,
    "blocked": status.HTTP_502_BAD_GATEWAY,
    "empty_response": status.HTTP_502_BAD_GATEWAY,
    "bad_response": status.HTTP_502_BAD_GATEWAY,
}


def llm_error_response(error: LLMError) -> JSONResponse:
    headers = {}
    if error.retry_after is not None:
        headers["Retry-After"] = str(max(1, math.ceil(error.retry_after)))  # whole seconds (RFC 9110)
    return JSONResponse(
        status_code=STATUS_BY_LLM_CODE.get(error.code, status.HTTP_502_BAD_GATEWAY),
        content={"detail": error.message, "code": error.code},
        headers=headers,
    )


# External research sources (services/openalex.py, services/arxiv.py).
STATUS_BY_SOURCE_CODE: dict[str, int] = {
    "rate_limited": status.HTTP_429_TOO_MANY_REQUESTS,
    "quota_exhausted": status.HTTP_429_TOO_MANY_REQUESTS,
    "unavailable": status.HTTP_503_SERVICE_UNAVAILABLE,
    "timeout": status.HTTP_504_GATEWAY_TIMEOUT,
    "bad_response": status.HTTP_502_BAD_GATEWAY,
}


def source_error_response(error: SourceError) -> JSONResponse:
    headers = {}
    if error.retry_after is not None:
        headers["Retry-After"] = str(max(1, math.ceil(error.retry_after)))
    return JSONResponse(
        status_code=STATUS_BY_SOURCE_CODE.get(error.code, status.HTTP_502_BAD_GATEWAY),
        content={"detail": error.message, "code": error.code},
        headers=headers,
    )


def _json_safe(value: object) -> object:
    """Replace NaN and ±Infinity (which JSON can't carry) with their names."""
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    if isinstance(value, dict):
        return {k: _json_safe(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_json_safe(v) for v in value]
    return value


def validation_error_response(error: RequestValidationError, *, echo_input: bool = True) -> JSONResponse:
    """FastAPI's 422 body (`{detail: [{type, loc, msg, input, …}]}`), safe to encode.

    Python's json module reads `NaN` and `Infinity` in a request body, and the error
    echoes the refused `input` back. Encoding that echo then fails (JSON has no NaN), so
    FastAPI's default handler turned a refused NaN into a 500.

    `echo_input=False` leaves the input out: on /auth it would contain a password.
    """
    problems = [p if echo_input else {k: p[k] for k in ("type", "loc", "msg")} for p in error.errors()]
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        content={"detail": _json_safe(jsonable_encoder(problems))},
    )


def install_error_handlers(app: FastAPI) -> None:
    for error_class, status_code in STATUS_BY_ERROR.items():

        def handler(request: Request, error: Exception, status_code: int = status_code) -> JSONResponse:
            # status_code is bound as a default argument: a plain closure would see
            # the loop variable's *last* value in every handler.
            assert isinstance(error, ServiceError)
            return JSONResponse(status_code=status_code, content={"detail": error.message})

        app.add_exception_handler(error_class, handler)

    # Two reasons for a 401 that a client must tell apart: "your session ended" and "wrong password".
    for auth_error, code in ((NotSignedInError, "not_signed_in"), (InvalidCredentialsError, "invalid_credentials")):

        def handle_auth_error(request: Request, error: Exception, code: str = code) -> JSONResponse:
            assert isinstance(error, ServiceError)
            return JSONResponse(status_code=status.HTTP_401_UNAUTHORIZED, content={"detail": error.message, "code": code})

        app.add_exception_handler(auth_error, handle_auth_error)

    def handle_invalid_invite(request: Request, error: Exception) -> JSONResponse:
        assert isinstance(error, InvalidInviteError)
        return JSONResponse(status_code=status.HTTP_403_FORBIDDEN, content={"detail": error.message, "code": "invalid_invite"})

    app.add_exception_handler(InvalidInviteError, handle_invalid_invite)

    def handle_too_many_attempts(request: Request, error: Exception) -> JSONResponse:
        assert isinstance(error, TooManyAttemptsError)
        return JSONResponse(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            content={"detail": error.message, "code": "too_many_attempts"},
            headers={"Retry-After": str(error.retry_after)},
        )

    app.add_exception_handler(TooManyAttemptsError, handle_too_many_attempts)

    def handle_llm_error(request: Request, error: Exception) -> JSONResponse:
        assert isinstance(error, LLMError)
        return llm_error_response(error)

    app.add_exception_handler(LLMError, handle_llm_error)

    def handle_source_error(request: Request, error: Exception) -> JSONResponse:
        assert isinstance(error, SourceError)
        return source_error_response(error)

    app.add_exception_handler(SourceError, handle_source_error)

    def handle_validation_error(request: Request, error: Exception) -> JSONResponse:
        assert isinstance(error, RequestValidationError)
        return validation_error_response(error, echo_input=not request.url.path.startswith("/api/v1/auth/"))

    app.add_exception_handler(RequestValidationError, handle_validation_error)
