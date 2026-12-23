"""Response schemas for the health endpoints."""

from typing import Literal

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: Literal["ok"]
    service: str
    version: str
    environment: str


class LLMStatusResponse(BaseModel):
    provider: str
    model: str = Field(description="The configured model (LLM_MODEL)")
    configured: bool = Field(
        description="An API key is set. Doesn't call the provider (no quota spent), so it can't tell whether the key works"
    )


class DatabaseHealthResponse(BaseModel):
    status: Literal["ok"]
    postgres_version: str
    pgvector_version: str | None = Field(description="None if the extension isn't installed (run migrations).")
