"""Research workspace routes: CRUD under /api/v1/workspaces.

    POST   /workspaces          create      → 201 Created + Location header
    GET    /workspaces          list (page) → 200
    GET    /workspaces/{id}     read one    → 200 | 404
    PATCH  /workspaces/{id}     update some → 200 | 404 | 409
    DELETE /workspaces/{id}     delete      → 204 No Content | 404

Every route acts as `CurrentUser` and passes `user.id` to the service, which only
touches that user's rows. Malformed input (bad JSON, unknown fields, a non-UUID id,
an out-of-range limit) is rejected with 422 by FastAPI before the route runs.
NotFoundError / ConflictError from services become 404 / 409 in app/api/errors.py.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Request, Response, status

from app.api.deps import CurrentUser, DbSession
from app.schemas.common import ErrorResponse
from app.schemas.workspaces import WorkspaceCreate, WorkspaceList, WorkspaceRead, WorkspaceUpdate
from app.services import workspaces as workspace_service

router = APIRouter(prefix="/workspaces", tags=["workspaces"])

NOT_FOUND = {status.HTTP_404_NOT_FOUND: {"model": ErrorResponse, "description": "No such workspace for this user"}}
CONFLICT = {status.HTTP_409_CONFLICT: {"model": ErrorResponse, "description": "Name already used by this user"}}


@router.post("", status_code=status.HTTP_201_CREATED, response_model=WorkspaceRead, responses=CONFLICT)
def create_workspace(
    body: WorkspaceCreate, db: DbSession, user: CurrentUser, request: Request, response: Response
) -> WorkspaceRead:
    workspace = workspace_service.create_workspace(db, user.id, name=body.name, description=body.description)
    # REST convention: a 201 says where the new resource lives. request.url_for resolves
    # the route by name against the whole app, so the /api/v1 prefix is included.
    response.headers["Location"] = str(request.url_for("get_workspace", workspace_id=str(workspace.id)))
    return WorkspaceRead.model_validate(workspace)


@router.get("", response_model=WorkspaceList)
def list_workspaces(
    db: DbSession,
    user: CurrentUser,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> WorkspaceList:
    items, total = workspace_service.list_workspaces(db, user.id, limit=limit, offset=offset)
    return WorkspaceList(
        items=[WorkspaceRead.model_validate(w) for w in items], total=total, limit=limit, offset=offset
    )


@router.get("/{workspace_id}", response_model=WorkspaceRead, responses=NOT_FOUND)
def get_workspace(workspace_id: uuid.UUID, db: DbSession, user: CurrentUser) -> WorkspaceRead:
    return WorkspaceRead.model_validate(workspace_service.get_workspace(db, user.id, workspace_id))


@router.patch("/{workspace_id}", response_model=WorkspaceRead, responses={**NOT_FOUND, **CONFLICT})
def update_workspace(
    workspace_id: uuid.UUID, body: WorkspaceUpdate, db: DbSession, user: CurrentUser
) -> WorkspaceRead:
    # exclude_unset: only the fields the client actually sent, so "omitted" and
    # "sent as null" stay different (null clears the description; omitted keeps it).
    changes = body.model_dump(exclude_unset=True)
    workspace = workspace_service.update_workspace(db, user.id, workspace_id, changes)
    return WorkspaceRead.model_validate(workspace)


@router.delete("/{workspace_id}", status_code=status.HTTP_204_NO_CONTENT, responses=NOT_FOUND)
def delete_workspace(workspace_id: uuid.UUID, db: DbSession, user: CurrentUser) -> None:
    workspace_service.delete_workspace(db, user.id, workspace_id)
