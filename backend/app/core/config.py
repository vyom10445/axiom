"""Application settings, loaded from environment variables (and backend/.env).

pydantic-settings reads each field from the environment variable of the same
name (case-insensitive) and validates its type at startup. A bad value stops
the server immediately with a clear error, instead of failing later at runtime.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, field_validator, model_validator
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
    # `disk`: STORAGE_DIR keeps the files. `database`: PostgreSQL does, and STORAGE_DIR only
    # holds copies that can be lost, for hosts whose disk is emptied at every restart.
    file_storage: Literal["disk", "database"] = "disk"

    # When set, creating an account needs this code. Whoever runs Axiom gives it to people.
    # A shared secret, not a password per person: change it to stop new sign-ups with it.
    signup_invite_code: SecretStr | None = None

    # Largest accepted PDF, in bytes (20 MiB default). Enforced while the upload
    # streams in (app/api/upload_limit.py), and again when the file is stored.
    max_upload_bytes: int = Field(default=20 * 1024 * 1024, gt=0)

    # Chunking for retrieval (services/chunking.py), in approximate tokens (words and
    # punctuation). 300 tokens stays under the 512-token input of common small
    # embedding models even after subword tokenization (~1.3 tokens per word).
    # Changing these doesn't touch stored chunks: run `python -m app.commands.rechunk`.
    chunk_size_tokens: int = Field(default=300, ge=50, le=2000)
    chunk_overlap_tokens: int = Field(default=50, ge=0)
    chunk_min_tokens: int = Field(default=40, ge=1)

    # Embeddings (services/embeddings.py). The model itself is fixed in code, not here:
    # its vector size is part of the database schema. Batch size and CPU threads were
    # measured on a laptop i5 (docs/ARCHITECTURE.md §6.9): one text at a time takes a third
    # of the processor time of batches of 8, because nothing is padded, and 4 threads leave
    # some cores for the API, which runs in the same process.
    embedding_batch_size: int = Field(default=1, ge=1, le=256)
    embedding_threads: int = Field(default=4, ge=1, le=64)

    # Semantic search (services/retrieval.py): matches whose cosine similarity to the
    # query is below this are left out as not relevant. Calibrated on real papers for
    # bge-small-en-v1.5 (docs/ARCHITECTURE.md §6.10); a request can pass its own.
    search_min_similarity: float = Field(default=0.62, ge=-1.0, le=1.0)

    # LLM inference (services/llm.py): Google's Gemini API, free tier (docs/ARCHITECTURE.md §6.11).
    # The key is a secret: only in backend/.env (git-ignored), never in the frontend or in
    # git. Without it the app still runs; only LLM features answer 503 "not configured".
    gemini_api_key: SecretStr | None = None
    # Which Gemini model. Free-tier models and their limits change: list the ones your key
    # can use with `uv run python -m app.commands.llm --list-models`.
    llm_model: str = Field(default="gemini-3.5-flash-lite", min_length=1, max_length=100, pattern=r"^[a-z0-9][a-z0-9.\-]*$")
    llm_timeout_seconds: float = Field(default=60.0, gt=0, le=600)
    llm_max_retries: int = Field(default=2, ge=0, le=5)  # for rate limits, timeouts, outages; never for a bad key
    llm_temperature: float = Field(default=0.2, ge=0.0, le=2.0)  # low: factual, repeatable answers
    llm_max_output_tokens: int = Field(default=2048, ge=16, le=65536)
    # Checked before any request is sent, to protect the free tier's token budget.
    llm_max_input_chars: int = Field(default=200_000, ge=1000, le=4_000_000)

    # AI requests one user can make per day (UTC), because all accounts share the quota above
    # (services/ai_usage.py). A research workflow over five papers takes up to eight.
    ai_daily_requests: int = Field(default=20, ge=1, le=100_000)

    # Paper Q&A (services/paper_qa.py, docs/ARCHITECTURE.md §6.12). Passages scoring below
    # QA_MIN_SIMILARITY aren't shown to the model; if none pass, the answer is "not covered"
    # and no LLM request is made. The context budget keeps each question small (one
    # request, a few thousand tokens) for the free tier.
    qa_top_k: int = Field(default=6, ge=1, le=20)
    # 0.45, not search's 0.62: generic paper questions ("what are the limitations?") score
    # 0.48–0.63 against their own paper; off-topic ones 0.35–0.50 (measured, §6.12).
    qa_min_similarity: float = Field(default=0.45, ge=-1.0, le=1.0)
    # ~20k characters ≈ 5k tokens: 6 retrieved passages + abstract + conclusion.
    qa_max_context_chars: int = Field(default=20_000, ge=1000, le=200_000)

    # Paper analysis (docs/ARCHITECTURE.md §6.14): one retrieval per aspect (10, local, no
    # quota), merged into one LLM request. 4 per aspect + abstract + conclusion is ≤ 42
    # passages; ~40k characters ≈ 10k tokens is the budget (a full paper is ~50–80k).
    analysis_top_k_per_aspect: int = Field(default=4, ge=1, le=10)
    analysis_min_similarity: float = Field(default=0.45, ge=-1.0, le=1.0)
    analysis_max_context_chars: int = Field(default=40_000, ge=5000, le=150_000)

    # Paper comparison (docs/ARCHITECTURE.md §6.15): built from stored analyses, one LLM
    # request. The budget covers the passages the analyses cite (≈ 7–14 per paper, ≈ 1.2k
    # characters each): 60k ≈ 15k tokens is enough for five papers.
    comparison_max_context_chars: int = Field(default=60_000, ge=10_000, le=150_000)

    # Research gaps (docs/ARCHITECTURE.md §6.17): built from stored analyses, one LLM request
    # over 2–10 papers. The papers' analysis items take ≈ 2–4k characters each; the rest of
    # the budget holds the passages they cite, limitations and future work first.
    # 100k ≈ 25k tokens, well inside the free tier's per-minute token limit.
    gap_max_context_chars: int = Field(default=100_000, ge=10_000, le=200_000)

    # Research discovery (docs/ARCHITECTURE.md §6.16): OpenAlex and arXiv, both free.
    # OpenAlex works without a key on a small daily budget shared by everyone on this IP
    # (≈ 100 searches); a free key from openalex.org/settings/api gives its own, 10× larger.
    # The key is a secret like the Gemini one: backend/.env only, sent in a query parameter
    # to OpenAlex (its documented way), never logged or returned.
    openalex_api_key: SecretStr | None = None
    discovery_timeout_seconds: float = Field(default=20.0, gt=0, le=120)
    # Search results are cached in memory this long: paging back, or the same search
    # again, costs neither OpenAlex budget nor arXiv's 3-second spacing.
    discovery_cache_seconds: int = Field(default=600, ge=0, le=86_400)

    @field_validator("storage_dir")
    @classmethod
    def resolve_storage_dir(cls, value: Path) -> Path:
        return value if value.is_absolute() else (BACKEND_DIR / value).resolve()

    @field_validator("signup_invite_code")
    @classmethod
    def validate_invite_code(cls, value: SecretStr | None) -> SecretStr | None:
        code = value.get_secret_value().strip() if value else ""
        if not code:
            return None
        if len(code) < 12:  # sign-ups are throttled, but a short code could still be guessed
            raise ValueError("SIGNUP_INVITE_CODE must have at least 12 characters.")
        return SecretStr(code)

    @field_validator("database_url")
    @classmethod
    def validate_database_url(cls, value: SecretStr) -> SecretStr:
        # Hosts hand out postgresql:// addresses; SQLAlchemy needs the driver's name in it.
        scheme, separator, rest = value.get_secret_value().partition("://")
        if separator and scheme in ("postgresql", "postgres"):
            value = SecretStr(f"postgresql+psycopg://{rest}")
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

    @model_validator(mode="after")
    def validate_chunking(self) -> "Settings":
        if self.chunk_overlap_tokens >= self.chunk_size_tokens // 2:
            raise ValueError("CHUNK_OVERLAP_TOKENS must be less than half of CHUNK_SIZE_TOKENS.")
        if self.chunk_min_tokens >= self.chunk_size_tokens:
            raise ValueError("CHUNK_MIN_TOKENS must be less than CHUNK_SIZE_TOKENS.")
        return self

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    """Return the settings, created once and then reused (cached)."""
    return Settings()
