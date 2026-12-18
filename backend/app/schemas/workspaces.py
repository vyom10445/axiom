"""Request and response schemas for /api/v1/workspaces (the API contract).

Three request/response roles, three shapes:
    WorkspaceCreate  what a client sends to create one (no id, no owner: the server decides those)
    WorkspaceUpdate  a PATCH body: every field optional; only the fields sent are changed
    WorkspaceRead    what the server returns

`extra="forbid"` on request bodies: an unknown field (a typo like "nmae", or an
attempt to set "owner_id") is a 422, not silently ignored.
"""

import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, StringConstraints, field_validator

# Whitespace is stripped first, then the length is checked, so "   " is rejected
# as empty here, before the database's ck_workspaces_name_not_blank ever sees it.
WorkspaceName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
# The column is TEXT (unbounded); the API still caps it so one request can't store megabytes.
Description = Annotated[str, StringConstraints(strip_whitespace=True, max_length=5000)]


class _RequestBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    @field_validator("description", check_fields=False)
    @classmethod
    def blank_description_is_none(cls, value: str | None) -> str | None:
        # "" and "   " mean "no description": store NULL, not an empty string.
        return value or None


class WorkspaceCreate(_RequestBody):
    name: WorkspaceName
    description: Description | None = None


class WorkspaceUpdate(_RequestBody):
    """PATCH semantics. Omitted field: unchanged. `"description": null`: cleared.

    `name` may be omitted but not null: a workspace always has a name.
    """

    name: WorkspaceName | None = None
    description: Description | None = None

    # Validators don't run on defaults, so this only fires when the client sends
    # "name": null explicitly. Omitting the field stays allowed.
    @field_validator("name", mode="before")
    @classmethod
    def name_not_null(cls, value: object) -> object:
        if value is None:
            raise ValueError("name can't be null")
        return value


class WorkspaceRead(BaseModel):
    # from_attributes: build this schema from an ORM object (workspace.name, ...)
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    owner_id: uuid.UUID
    name: str
    description: str | None
    created_at: datetime
    updated_at: datetime


class WorkspaceList(BaseModel):
    """One page of workspaces. `total` counts all of the user's workspaces, for paging UIs."""

    items: list[WorkspaceRead]
    total: int
    limit: int
    offset: int
