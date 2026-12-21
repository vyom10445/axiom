"""Application settings, loaded from environment variables (and backend/.env).

pydantic-settings reads each field from the environment variable of the same
name (case-insensitive) and validates its type at startup. A bad value stops
the server immediately with a clear error, instead of failing later at runtime.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Resolve backend/.env relative to this file (backend/app/core/config.py), so it
# is found no matter which directory the server is started from.
BACKEND_DIR = Path(__file__).resolve().parents[2]
ENV_FILE = BACKEND_DIR / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, env_file_encoding="utf-8", extra="ignore")

    app_env: Literal["development", "test", "production"] = "development"

    # Comma-separated list of browser origins allowed to call the API (CORS).
    cors_origins: str = "http://localhost:5173"

    # SQLAlchemy URL, e.g. postgresql+psycopg://user:password@localhost:5432/axiom
    # Required, with no default. SecretStr keeps the password out of logs and
    # tracebacks: printing the settings shows '**********'.
    database_url: SecretStr

    # Where uploaded files are kept. Private: nothing serves this directory directly;
    # files leave it only through owner-checked API endpoints. A relative path is
    # resolved against backend/, so it doesn't depend on the working directory.
    storage_dir: Path = BACKEND_DIR / "storage"

    # Largest accepted PDF, in bytes (50 MiB default). Enforced while the upload
    # streams in (app/api/upload_limit.py), and again when the file is stored.
    max_upload_bytes: int = Field(default=50 * 1024 * 1024, gt=0)

    @field_validator("storage_dir")
    @classmethod
    def resolve_storage_dir(cls, value: Path) -> Path:
        return value if value.is_absolute() else (BACKEND_DIR / value).resolve()

    @field_validator("database_url")
    @classmethod
    def validate_database_url(cls, value: SecretStr) -> SecretStr:
        if not value.get_secret_value().startswith("postgresql+psycopg://"):
            raise ValueError("DATABASE_URL must start with 'postgresql+psycopg://' (PostgreSQL via the psycopg 3 driver).")
        return value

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
