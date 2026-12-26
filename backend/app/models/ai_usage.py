"""The `ai_usage` table: how many AI requests a user made on a day. One row per user and day.

A counter, not a log: it says how many, never what was asked. It's in the database because
a count in memory would start again at zero whenever the API restarts.
"""

import uuid
from datetime import date

from sqlalchemy import CheckConstraint, Date, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class AiUsage(Base):
    __tablename__ = "ai_usage"
    __table_args__ = (CheckConstraint("requests >= 0", name="requests_not_negative"),)

    # The primary key is what makes counting safe: two simultaneous requests meet on one row.
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)  # in UTC
    requests: Mapped[int]
