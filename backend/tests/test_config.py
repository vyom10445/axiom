import pytest
from pydantic import ValidationError

from app.core.config import ENV_FILE, Settings, get_settings


def test_env_file_is_backend_dotenv() -> None:
    assert ENV_FILE.parent.name == "backend"
    assert ENV_FILE.name == ".env"


def test_database_url_is_hidden_when_printed() -> None:
    settings = get_settings()

    assert settings.database_url.get_secret_value().startswith("postgresql+psycopg://")
    assert "**********" in repr(settings.database_url)
    assert settings.database_url.get_secret_value() not in repr(settings)


def test_database_url_must_use_psycopg_driver() -> None:
    with pytest.raises(ValidationError, match="postgresql\\+psycopg://"):
        Settings(database_url="mysql://user:pw@localhost/db")


def test_wildcard_cors_origin_is_rejected() -> None:
    with pytest.raises(ValidationError, match="Wildcard"):
        Settings(database_url="postgresql+psycopg://u:p@localhost/db", cors_origins="*")


@pytest.mark.parametrize(
    ("values", "message"),
    [
        ({"chunk_size_tokens": 100, "chunk_overlap_tokens": 50}, "less than half"),
        ({"chunk_size_tokens": 100, "chunk_overlap_tokens": 0, "chunk_min_tokens": 100}, "CHUNK_MIN_TOKENS"),
        ({"chunk_size_tokens": 10}, "greater than or equal"),
    ],
)
def test_inconsistent_chunking_settings_are_rejected(values: dict, message: str) -> None:
    with pytest.raises(ValidationError, match=message):
        Settings(database_url="postgresql+psycopg://u:p@localhost/db", **values)


@pytest.mark.parametrize("scheme", ["postgres", "postgresql", "postgresql+psycopg"])
def test_a_hosts_database_url_gets_the_driver(scheme: str) -> None:
    settings = Settings(database_url=f"{scheme}://u:p@db.example.org/axiom?sslmode=require")
    assert settings.database_url.get_secret_value() == "postgresql+psycopg://u:p@db.example.org/axiom?sslmode=require"


def test_an_empty_invite_code_is_none_and_a_short_one_is_refused() -> None:
    url = "postgresql+psycopg://u:p@localhost/db"
    assert Settings(database_url=url, signup_invite_code="  ").signup_invite_code is None
    with pytest.raises(ValidationError, match="at least 12 characters"):
        Settings(database_url=url, signup_invite_code="letmein")
