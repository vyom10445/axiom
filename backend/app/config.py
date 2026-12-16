"""Application settings, loaded from environment variables (and backend/.env).

pydantic-settings reads each field from the environment variable of the same
name (case-insensitive) and validates its type at startup. A bad value stops
the server immediately with a clear error, instead of failing later at runtime.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Resolve .env relative to this file, so it is found no matter which
# directory the server is started from.
ENV_FILE = Path(__file__).resolve().parent.parent / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, env_file_encoding="utf-8", extra="ignore")

    app_env: Literal["development", "test", "production"] = "development"

    # Comma-separated list of browser origins allowed to call the API (CORS).
    cors_origins: str = "http://localhost:5173"

    @field_validator("cors_origins")
    @classmethod
    def validate_cors_origins(cls, value: str) -> str:
        for origin in (part.strip() for part in value.split(",")):
            if origin == "*":
                raise ValueError("Wildcard CORS origin '*' is not allowed; list origins explicitly.")
            if origin and not origin.startswith(("http://", "https://")):
                raise ValueError(f"Invalid CORS origin {origin!r}: must start with http:// or https://")
        return value

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    """Return the settings, created once and then reused (cached)."""
    return Settings()
