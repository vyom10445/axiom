"""Response schemas for /api/v1/papers (the API contract).

An upload arrives as multipart/form-data, not JSON, so there is no request-body
model: the route declares the form fields (`file`, `workspace_id`, `title`) directly.

    PaperRead      a paper's bibliographic record, its file (if any), its workspaces
    PaperList      one page of PaperRead, with the total count, for the Library
    PaperUpdate    a PATCH body: the bibliographic fields a user may correct
    PaperFileRead  facts about the stored PDF and the state of its text extraction.
                   `storage_key` (where the bytes are on disk) is deliberately absent:
                   it's an internal detail; the file comes from GET /papers/{id}/file.
    ExtractedMetadataRead  everything the extractor detected, each field as
                   {value, source, confidence}. Detection is not truth: a client
                   should present medium/low values as suggestions to verify.
    PaperTextRead  the extracted text, page by page.
"""

import re
import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

ProcessingStatus = Literal["uploaded", "processing", "completed", "failed"]
EmbeddingStatus = Literal["pending", "processing", "completed", "failed"]
# How GET /papers can order the Library. A fixed vocabulary, not a column name from
# the client: the server maps each value to an ORDER BY it chose (never interpolated).
PaperSort = Literal["newest", "oldest", "title", "title_desc"]
# Metadata search text. Capped, so one query can't make the database scan with a huge pattern.
SearchText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]

DOI_PATTERN = re.compile(r"^10\.\d{4,9}/\S+$")
DOI_PREFIXES = re.compile(r"^(https?://(dx\.)?doi\.org/|doi:\s*)", re.IGNORECASE)
# New-style (2301.01234) and old-style (hep-th/9901001) arXiv identifiers.
ARXIV_PATTERN = re.compile(r"^(\d{4}\.\d{4,5}|[a-z][a-z.\-]*/\d{7})$")
ARXIV_PREFIXES = re.compile(r"^(https?://(export\.)?arxiv\.org/(abs|pdf)/|arxiv:\s*)", re.IGNORECASE)
# The same rules as services/identifiers.py (schemas import nothing from app);
# tests/services/test_identifiers.py checks that the two agree.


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
    embedding_status: EmbeddingStatus | None = Field(
        description="null: nothing to embed yet (no extracted chunks); else pending, processing, completed or failed"
    )
    embedding_error_code: str | None = Field(description="When failed: model_unavailable, model_mismatch or internal_error")
    embedding_error: str | None
    embedding_attempts: int
    embedded_at: datetime | None
    embedding_model: str | None = Field(description="The model (name@revision) that made the vectors, once completed")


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
    openalex_id: str | None = Field(description="OpenAlex work id, for papers saved from Research Discovery")
    url: str | None
    file: PaperFileRead | None
    workspace_ids: list[uuid.UUID] = Field(description="Workspaces this paper is linked to")
    metadata_sources: dict[str, str] = Field(
        description='Where each field\'s value came from: "user", "filename", an extraction source, '
        'or the research source it was saved from ("openalex", "arxiv")'
    )
    created_at: datetime
    updated_at: datetime


class PaperList(BaseModel):
    """One page of papers. `total` counts every paper matching the filter, for paging UIs."""

    items: list[PaperRead]
    total: int
    limit: int
    offset: int


Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
AuthorName = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
Abstract = Annotated[str, StringConstraints(strip_whitespace=True, max_length=10_000)]
Venue = Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)]
Identifier = Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)]
Url = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2048)]


class PaperUpdate(BaseModel):
    """PATCH semantics, like WorkspaceUpdate: an omitted field is unchanged, `null` clears it.

    Every field that is sent becomes the user's value (metadata_sources[field] =
    "user"), even if it equals the current one: sending detected authors back is how
    a user confirms them. Extraction never overwrites a user's value afterwards.
    Values are normalized here (DOI lowercase without "https://doi.org/", arXiv id
    without "arXiv:" or a version), so they match what extraction stores.
    """

    model_config = ConfigDict(extra="forbid")

    title: Title | None = None
    authors: list[AuthorName] | None = Field(default=None, max_length=100)
    abstract: Abstract | None = None
    publication_year: int | None = Field(default=None, ge=1000, le=2100)
    venue: Venue | None = None
    doi: Identifier | None = None
    arxiv_id: Identifier | None = None
    url: Url | None = None

    @field_validator("title", mode="before")
    @classmethod
    def title_not_null(cls, value: object) -> object:
        if value is None:
            raise ValueError("title can't be null: every paper has a title")
        return value

    @field_validator("authors")
    @classmethod
    def drop_blank_authors(cls, value: list[str] | None) -> list[str]:
        return [name for name in value or [] if name]  # null or [] both mean "no authors"

    @field_validator("abstract", "venue", "doi", "arxiv_id", "url")
    @classmethod
    def blank_is_none(cls, value: str | None) -> str | None:
        return value or None

    @field_validator("doi")
    @classmethod
    def normalize_doi(cls, value: str | None) -> str | None:
        if value is None:
            return None
        doi = DOI_PREFIXES.sub("", value).rstrip(".").lower()
        if not DOI_PATTERN.match(doi):
            raise ValueError("Enter a DOI such as 10.1038/nature14539")
        return doi

    @field_validator("arxiv_id")
    @classmethod
    def normalize_arxiv_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        arxiv_id = re.sub(r"(\.pdf)?$", "", ARXIV_PREFIXES.sub("", value.strip()), flags=re.IGNORECASE)
        arxiv_id = re.sub(r"v\d+$", "", arxiv_id).lower()
        if not ARXIV_PATTERN.match(arxiv_id):
            raise ValueError("Enter an arXiv ID such as 1706.03762")
        return arxiv_id

    @field_validator("url")
    @classmethod
    def http_url(cls, value: str | None) -> str | None:
        # Only web links: a "javascript:" or "file:" URL must never become a clickable link.
        if value is not None and not re.match(r"^https?://[^\s/]+\.[^\s]*$", value, re.IGNORECASE):
            raise ValueError("Enter a web address starting with http:// or https://")
        return value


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


class ChunkRead(BaseModel):
    """A passage of the extracted text (Session 3.2). Where it is: from (start_page,
    start_offset) to (end_page, end_offset) in the pages' text; offsets are characters,
    the end exclusive. `text` is whitespace-normalized, without running headers."""

    model_config = ConfigDict(from_attributes=True)

    chunk_index: int
    text: str
    token_count: int
    start_page: int
    start_offset: int
    end_page: int
    end_offset: int
    section: str | None
    embedded: bool  # has a vector
    embedding: list[float] | None = Field(
        default=None, description="The vector itself, only with ?include_embeddings=true"
    )


class PaperChunksRead(BaseModel):
    paper_id: uuid.UUID
    # How the chunks were made (chunker version, tokenizer, sizes), or null if the
    # paper was extracted before chunking existed and hasn't been re-chunked yet.
    chunking: dict[str, Any] | None
    total: int
    embedded_count: int  # chunks with a vector, of `total`
    limit: int
    offset: int
    chunks: list[ChunkRead]
