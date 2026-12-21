"""Response schemas for /api/v1/papers (the API contract).

An upload arrives as multipart/form-data, not JSON, so there is no request-body
model: the route declares the form fields (`file`, `workspace_id`, `title`) directly.

    PaperRead      a paper's bibliographic record, its file (if any), its workspaces
    PaperFileRead  facts about the stored PDF. `storage_key` (where the bytes are on
                   disk) is deliberately absent: it's an internal detail, and the
                   file is fetched through GET /papers/{id}/file instead.
"""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class PaperFileRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    original_filename: str
    content_type: str
    size_bytes: int
    sha256: str = Field(description="SHA-256 of the stored bytes (hex); lets a client verify a download")
    uploaded_at: datetime = Field(validation_alias="created_at")


class PaperRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    owner_id: uuid.UUID
    title: str
    authors: list[str]
    abstract: str | None
    publication_year: int | None
    venue: str | None
    doi: str | None
    arxiv_id: str | None
    url: str | None
    file: PaperFileRead | None
    workspace_ids: list[uuid.UUID] = Field(description="Workspaces this paper is linked to")
    created_at: datetime
    updated_at: datetime
