"""Engine, session factory and the per-request session dependency.

This is the only module that knows how to connect to PostgreSQL. Routes never
create connections; they receive a session through `Depends(get_db)` (see the
`DbSession` alias in app/api/deps.py) and pass it to services.

    engine        - owns the connection pool; one per process
    SessionLocal  - factory that creates a new Session (unit of work) on demand
    get_db        - FastAPI dependency: one session per request, always closed
    session_scope - a session for work outside a request (background tasks, scripts)
"""

from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings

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


@contextmanager
def session_scope() -> Iterator[Session]:
    """A session for work that outlives a request, such as a background task.

    A background task runs *after* the response is sent, when the request's session
    has already been closed, so it opens its own: `with session_scope() as db: ...`.
    """
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()
