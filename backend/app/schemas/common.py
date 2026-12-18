"""Schemas shared by every API area."""

from pydantic import BaseModel


class ErrorResponse(BaseModel):
    """Shape of error bodies, matching FastAPI's default {"detail": ...}.

    Validation failures (422) keep FastAPI's richer shape, where `detail` is a list
    of {loc, msg, type}, so clients can point at the exact field.
    """

    detail: str
