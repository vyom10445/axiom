"""Columns shared by most tables.

A mixin is a plain class whose mapped columns are copied into every model that
inherits it. It is not a table itself.
"""

import uuid
from datetime import datetime

from sqlalchemy import DateTime, func
from sqlalchemy.orm import Mapped, mapped_column


class UUIDPrimaryKeyMixin:
    """`id`: a UUIDv7 primary key, generated in Python when the object is created.

    UUIDv7 (Python 3.14's `uuid.uuid7`) starts with a millisecond timestamp, so new
    ids sort after older ones. B-tree index inserts then land at the end of the index
    instead of at random pages (as UUIDv4 does), and ids still can't be guessed the
    way 1, 2, 3 can. Generating the id in Python means it is known before the INSERT
    runs, so code can link related objects before flushing.
    """

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid7)


class TimestampMixin:
    """`created_at` / `updated_at`, timezone-aware and set by the database clock.

    `server_default=now()` is part of the table definition, so every INSERT gets a
    value, including raw SQL. `onupdate` is applied by SQLAlchemy only: an UPDATE
    written as raw SQL won't bump `updated_at` (a trigger would; not needed yet).
    """

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
