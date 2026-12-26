"""The tests' own database, so real rows can't break a test and a test can't touch real rows.

It sits beside the development database under the same name plus `_test` (axiom →
axiom_test), on the same server with the same credentials. `use_test_database` must run
before anything imports app.db.session, which builds its engine from DATABASE_URL.
"""

import os
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, pool, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import OperationalError

from app.core.config import get_settings

SUFFIX = "_test"
MIGRATIONS = Path(__file__).resolve().parent.parent / "migrations"
_LOCK = 5_202_612_25  # any fixed number: two test runs at once take turns preparing


def use_test_database() -> None:
    """Point this process, and any it starts, at the test database."""
    url = make_url(get_settings().database_url.get_secret_value())
    if not (url.database or "").endswith(SUFFIX):
        url = url.set(database=f"{url.database}{SUFFIX}")
    # An environment variable outranks backend/.env in pydantic-settings.
    os.environ["DATABASE_URL"] = url.render_as_string(hide_password=False)
    # What someone tries out in backend/.env must not change what the tests see.
    os.environ |= {"SIGNUP_INVITE_CODE": "", "FILE_STORAGE": "disk"}
    get_settings.cache_clear()


def prepare_test_database() -> bool:
    """Create the test database if needed and migrate it. False if PostgreSQL isn't running."""
    url = make_url(get_settings().database_url.get_secret_value())
    name = url.database or ""
    if not name.endswith(SUFFIX):
        raise RuntimeError(f"Refusing to prepare {name!r}: a test database's name ends in {SUFFIX!r}")

    # CREATE DATABASE can't run in a transaction, nor from the database being created.
    server = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT", poolclass=pool.NullPool)
    try:
        connection = server.connect()
    except OperationalError:
        return False
    with connection:  # closing it also releases the lock
        connection.execute(text("SELECT pg_advisory_lock(:key)"), {"key": _LOCK})
        if not connection.scalar(text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": name}):
            connection.execute(text(f"CREATE DATABASE {connection.dialect.identifier_preparer.quote(name)}"))
        # No ini file: migrations/env.py would otherwise reconfigure logging and break caplog.
        config = Config()
        config.set_main_option("script_location", str(MIGRATIONS).replace("%", "%%"))
        command.upgrade(config, "head")
    return True
