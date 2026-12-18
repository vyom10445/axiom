"""Workspace service: create, list, read, update and delete a user's workspaces.

Ownership is enforced here, in every query: each function takes the `owner_id`
of the acting user and only ever touches rows with that owner. Another user's
workspace behaves exactly like a missing one (NotFoundError), so the API never
reveals that it exists.

There is no separate repository layer (see docs/ARCHITECTURE.md §4.3): these
functions are short enough that the queries live next to the rules they serve.

Transactions: each write function is one unit of work and commits it. Reads
don't commit.
"""

import uuid
from collections.abc import Mapping, Sequence

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Workspace
from app.services.errors import ConflictError, NotFoundError

# Fields a client may change. owner_id, id and timestamps are never client-editable.
UPDATABLE_FIELDS = frozenset({"name", "description"})
NAME_TAKEN_CONSTRAINT = "uq_workspaces_owner_id_name"


def list_workspaces(db: Session, owner_id: uuid.UUID, *, limit: int, offset: int) -> tuple[Sequence[Workspace], int]:
    """One page of the user's workspaces, most recently updated first, plus the total count."""
    owned = Workspace.owner_id == owner_id
    total = db.scalar(select(func.count()).select_from(Workspace).where(owned))
    items = db.scalars(
        select(Workspace)
        .where(owned)
        # id as a tie-breaker: without a unique last sort key, rows with equal
        # updated_at could swap places between pages.
        .order_by(Workspace.updated_at.desc(), Workspace.id.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    return items, total


def get_workspace(db: Session, owner_id: uuid.UUID, workspace_id: uuid.UUID) -> Workspace:
    workspace = db.scalars(
        select(Workspace).where(Workspace.id == workspace_id, Workspace.owner_id == owner_id)
    ).one_or_none()
    if workspace is None:
        raise NotFoundError("Workspace not found")
    return workspace


def create_workspace(db: Session, owner_id: uuid.UUID, *, name: str, description: str | None) -> Workspace:
    workspace = Workspace(owner_id=owner_id, name=name, description=description)
    db.add(workspace)
    _commit_or_conflict(db, name)
    db.refresh(workspace)  # load created_at / updated_at, which the database generated
    return workspace


def update_workspace(
    db: Session, owner_id: uuid.UUID, workspace_id: uuid.UUID, changes: Mapping[str, object]
) -> Workspace:
    """Apply a partial update. `changes` holds only the fields the client sent.

    A key that is present with value None means "clear it" (description only;
    the API schema doesn't allow a null name). A key that is absent means "leave it".
    """
    unknown = changes.keys() - UPDATABLE_FIELDS
    if unknown:
        raise ValueError(f"Not updatable: {sorted(unknown)}")  # a programming error, not a client error

    workspace = get_workspace(db, owner_id, workspace_id)
    for field, value in changes.items():
        setattr(workspace, field, value)

    if db.is_modified(workspace):  # an empty PATCH (or one that changes nothing) writes nothing
        _commit_or_conflict(db, workspace.name)
        db.refresh(workspace)  # updated_at was set by the database
    return workspace


def delete_workspace(db: Session, owner_id: uuid.UUID, workspace_id: uuid.UUID) -> None:
    """Delete the workspace. Its paper links go with it (ON DELETE CASCADE); papers stay in the Library."""
    workspace = get_workspace(db, owner_id, workspace_id)
    db.delete(workspace)
    db.commit()


def _commit_or_conflict(db: Session, name: str) -> None:
    """Commit, turning the duplicate-name constraint into a ConflictError.

    We let the database decide instead of checking "does this name exist?" first:
    two requests could both pass such a check and then one INSERT would still fail.
    The unique constraint is the only check that can't race.
    """
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        if getattr(error.orig.diag, "constraint_name", None) == NAME_TAKEN_CONSTRAINT:
            raise ConflictError(f"You already have a workspace named {name!r}") from error
        raise  # any other integrity failure is a bug: let it surface as a 500
