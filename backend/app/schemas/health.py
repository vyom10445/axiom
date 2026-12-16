"""Response schemas for the health endpoints."""

from typing import Literal

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: Literal["ok"]
    service: str
    version: str
    environment: str


class DatabaseHealthResponse(BaseModel):
    status: Literal["ok"]
    postgres_version: str
    pgvector_version: str | None = Field(description="None if the extension isn't installed (run migrations).")


class ErrorResponse(BaseModel):
    """Shape of error bodies, matching FastAPI's default {"detail": ...}."""

    detail: str
