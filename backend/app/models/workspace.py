"""Research workspaces (projects) and the workspace <-> paper link table.

A workspace groups the sources of one line of research. Later it also groups
notes, graphs, gaps, experiments and agent runs. Papers are not owned by a
workspace: they live in the user's Library, and `workspace_papers` links them.
So one paper can belong to several workspaces and still exists once.
"""

import uuid
from typing import TYPE_CHECKING

from sqlalchemy import CheckConstraint, Column, DateTime, ForeignKey, String, Table, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.mixins import TimestampMixin, UUIDPrimaryKeyMixin

if TYPE_CHECKING:
    from app.models.paper import Paper
    from app.models.user import User

# Many-to-many association table. It has no ORM class of its own: rows are created
# and deleted by appending to / removing from `workspace.papers`.
# If a link later needs its own fields that code edits (who added it, a note, an
# order), it gets promoted to a mapped "association object" class.
workspace_papers = Table(
    "workspace_papers",
    Base.metadata,
    # Composite primary key: the pair is unique, so a paper can't be added to the
    # same workspace twice, and the PK index serves "papers in workspace X" lookups.
    Column("workspace_id", ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True),
    # index=True: the PK index starts with workspace_id, so it can't serve "workspaces
    # containing paper Y", or the cascade when a paper is deleted. This one can.
    # (PostgreSQL does not index foreign keys automatically.)
    Column("paper_id", ForeignKey("papers.id", ondelete="CASCADE"), primary_key=True, index=True),
    Column("added_at", DateTime(timezone=True), server_default=func.now(), nullable=False),
)


class Workspace(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "workspaces"
    __table_args__ = (
        # One user can't have two workspaces with the same name. The constraint's index
        # starts with owner_id, so it also serves "all workspaces of user X"; a separate
        # owner_id index would be redundant.
        UniqueConstraint("owner_id", "name", name="uq_workspaces_owner_id_name"),
        CheckConstraint("btrim(name) <> ''", name="name_not_blank"),
    )

    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)  # `| None` makes the column nullable

    owner: Mapped["User"] = relationship(back_populates="workspaces")
    # Many-to-many through workspace_papers. passive_deletes: when a workspace is
    # deleted, PostgreSQL removes its link rows (ON DELETE CASCADE); the papers stay.
    papers: Mapped[list["Paper"]] = relationship(
        secondary=workspace_papers, back_populates="workspaces", passive_deletes=True
    )

    def __repr__(self) -> str:
        return f"<Workspace {self.name!r}>"
