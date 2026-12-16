"""Database setup: engine, session factory, declarative base, FastAPI dependency.

This is the only module that knows how to connect to PostgreSQL. Routes never
create connections themselves; they ask for a session with `Depends(get_db)`.

    engine        - owns the connection pool; one per process
    SessionLocal  - factory that creates a new Session (unit of work) on demand
    Base          - parent class for ORM models; Base.metadata is what Alembic
                    compares against the database to generate migrations
    get_db        - FastAPI dependency: one session per request, always closed
"""

from collections.abc import Iterator

from sqlalchemy import MetaData, create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings

# Deterministic names for indexes and constraints. Without this, PostgreSQL
# invents names, and Alembic can't reliably find them later to alter or drop.
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    """Base class for all ORM models (none yet: tables are designed per module)."""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)


# create_engine() does NOT connect yet: connections open lazily on first use,
# so importing this module (e.g. in tests) never needs a running database.
engine = create_engine(
    get_settings().database_url.get_secret_value(),
    pool_size=5,         # connections kept open and reused
    max_overflow=10,     # extra connections allowed under bursts (closed afterwards)
    pool_pre_ping=True,  # test a pooled connection before use; replaces dead ones transparently
    pool_recycle=1800,   # retire connections older than 30 min
)

SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,         # SQL is sent when we flush/commit, not on every attribute access
    expire_on_commit=False,  # objects stay readable after commit (useful when returning them)
)


def get_db() -> Iterator[Session]:
    """Yield a database session for one request and always close it afterwards.

    Closing returns the connection to the pool. Any transaction that wasn't
    committed is rolled back, so a failed request never leaves half-written data.
    """
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()
