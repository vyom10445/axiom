"""Alembic migration environment.

Alembic runs this file for every command (upgrade, downgrade, revision ...).
It connects using the same settings as the application (DATABASE_URL from
backend/.env) and compares the database against `Base.metadata`, the
collection of all ORM models, for `alembic revision --autogenerate`.
"""

from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine, pool

from app.config import get_settings
from app.db import Base

# Import model modules here as they are created, so their tables register on
# Base.metadata and autogenerate can see them. (None exist yet.)

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata
database_url = get_settings().database_url.get_secret_value()


def run_migrations_offline() -> None:
    """Emit SQL to stdout instead of executing it (`alembic upgrade head --sql`).
    Useful to review exactly what a migration will do."""
    context.configure(
        url=database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Connect to the database and apply migrations inside a transaction."""
    # NullPool: a migration is a one-off command, so there's no point keeping a pool.
    connectable = create_engine(database_url, poolclass=pool.NullPool)

    with connectable.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
