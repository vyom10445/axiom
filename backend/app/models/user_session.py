"""The `user_sessions` table: one row per signed-in browser.

The browser's cookie holds a random token; this table holds only that token's SHA-256.
Someone who reads the table (a leaked backup, an SQL injection) can't turn a hash back
into a token, so they can't act as anyone. Deleting a row signs that browser out at once,
which a self-contained token (JWT) can't do.
"""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, LargeBinary, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base
from app.models.mixins import UUIDPrimaryKeyMixin


class UserSession(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "user_sessions"
    __table_args__ = (CheckConstraint("octet_length(token_hash) = 32", name="token_hash_is_sha256"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[bytes] = mapped_column(LargeBinary, unique=True)  # the unique index serves the lookup
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_used_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # The hard limit. The idle limit is computed from last_used_at (services/auth.py).
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
