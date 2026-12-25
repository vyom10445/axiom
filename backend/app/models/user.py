"""The `users` table: the owner of workspaces and papers.

Signed-in browsers are in `user_sessions`; hashing is in services/passwords.py.
"""

from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin

if TYPE_CHECKING:  # imported only for type checkers, avoiding circular imports at runtime
    from app.models.paper import Paper
    from app.models.workspace import Workspace


class User(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "users"
    __table_args__ = (
        # Emails are compared case-insensitively. Storing them lowercased (enforced
        # here, normalized by the service layer) lets a plain UNIQUE index do that.
        CheckConstraint("email = lower(email)", name="email_lowercase"),
        CheckConstraint("btrim(display_name) <> ''", name="display_name_not_blank"),
    )

    # 320 = the longest valid address (64-char local part + @ + 255-char domain).
    email: Mapped[str] = mapped_column(String(320), unique=True)
    display_name: Mapped[str] = mapped_column(String(120))
    # An Argon2id hash, never the password. NULL = nobody can sign in as this user (the
    # local user from before accounts, until `app.commands.account claim`).
    password_hash: Mapped[str | None] = mapped_column(String(255))

    # One-to-many: a user owns many workspaces and many papers. The foreign key
    # lives on the "many" side (workspaces.owner_id, papers.owner_id).
    #   cascade="all, delete-orphan": deleting a User through the ORM deletes its rows too.
    #   passive_deletes=True: let PostgreSQL's ON DELETE CASCADE do it in one statement,
    #     instead of SQLAlchemy loading every child just to delete it.
    workspaces: Mapped[list["Workspace"]] = relationship(
        back_populates="owner", cascade="all, delete-orphan", passive_deletes=True
    )
    papers: Mapped[list["Paper"]] = relationship(
        back_populates="owner", cascade="all, delete-orphan", passive_deletes=True
    )

    def __repr__(self) -> str:
        return f"<User {self.email}>"
