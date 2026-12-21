"""Response schemas for /api/v1/papers (the API contract).

An upload arrives as multipart/form-data, not JSON, so there is no request-body
model: the route declares the form fields (`file`, `workspace_id`, `title`) directly.

    PaperRead      a paper's bibliographic record, its file (if any), its workspaces
    PaperFileRead  facts about the stored PDF and the state of its text extraction.
                   `storage_key` (where the bytes are on disk) is deliberately absent:
                   it's an internal detail; the file comes from GET /papers/{id}/file.
    ExtractedMetadataRead  everything the extractor detected, each field as
                   {value, source, confidence}. Detection is not truth: a client
                   should present medium/low values as suggestions to verify.
    PaperTextRead  the extracted text, page by page.
"""

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

ProcessingStatus = Literal["uploaded", "processing", "completed", "failed"]


class DetectedValue(BaseModel):
    value: str | list[str]
    source: Literal["pdf_metadata", "pdf_layout", "pdf_text"] = Field(
        description="pdf_metadata: the PDF's Info dictionary; pdf_layout: fonts and positions on page 1; "
        "pdf_text: patterns in the extracted text"
    )
    confidence: Literal["high", "medium", "low"] = Field(
        description="high: two signals agree or an explicit label; medium: one plausible signal; "
        "low: heuristic guess, never applied to the paper automatically"
    )


class ExtractorInfo(BaseModel):
    library: str
    version: str
    pipeline_version: int


class ExtractedMetadataRead(BaseModel):
    title: DetectedValue | None
    authors: DetectedValue | None
    abstract: DetectedValue | None
    doi: DetectedValue | None
    arxiv_id: DetectedValue | None
    keywords: DetectedValue | None
    document: dict[str, Any] = Field(description="Technical facts: page counts, producer, creator, encryption, …")
    warnings: list[str]
    extractor: ExtractorInfo


class PaperFileRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    original_filename: str
    content_type: str
    size_bytes: int
    sha256: str = Field(description="SHA-256 of the stored bytes (hex); lets a client verify a download")
    uploaded_at: datetime = Field(validation_alias="created_at")
    processing_status: ProcessingStatus
    processing_error_code: str | None = Field(
        description="When failed: encrypted, unreadable, empty_document, no_text_layer, too_many_pages, "
        "file_missing or internal_error"
    )
    processing_error: str | None
    processing_attempts: int
    processing_started_at: datetime | None
    processed_at: datetime | None
    page_count: int | None
    extracted_metadata: ExtractedMetadataRead | None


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
    metadata_sources: dict[str, str] = Field(
        description='Where each field\'s value came from: "user", "filename", or an extraction source'
    )
    created_at: datetime
    updated_at: datetime


class PageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    page_number: int
    text: str


class PaperTextRead(BaseModel):
    """The full text is the pages joined in order; it isn't stored a second time."""

    paper_id: uuid.UUID
    page_count: int
    char_count: int
    pages: list[PageRead]
