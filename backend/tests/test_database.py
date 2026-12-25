import pytest
from sqlalchemy import text

from app.db.session import engine
from tests import database


def test_tests_never_use_the_development_database() -> None:
    assert engine.url.database is not None
    assert engine.url.database.endswith(database.SUFFIX)


def test_only_a_test_database_is_prepared(monkeypatch: pytest.MonkeyPatch) -> None:
    class Settings:
        class database_url:
            get_secret_value = staticmethod(lambda: "postgresql+psycopg://u:p@localhost/axiom")

    monkeypatch.setattr(database, "get_settings", lambda: Settings)
    with pytest.raises(RuntimeError, match="Refusing"):
        database.prepare_test_database()


@pytest.mark.db
def test_the_test_database_is_migrated_and_empty() -> None:
    with engine.connect() as connection:
        assert connection.scalar(text("SELECT count(*) FROM alembic_version")) == 1
        assert connection.scalar(text("SELECT count(*) FROM papers")) == 0
