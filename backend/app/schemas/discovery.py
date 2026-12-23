"""Request and response schemas for /api/v1/discovery (research discovery).

    DiscoverySearchParams   GET /discovery/search's query parameters, validated here
    DiscoveryResult         one paper as the source describes it, and whether it's
                            already in the user's Library (`library_paper_id`)
    DiscoverySearchResponse one page of results, with paging facts
    DiscoverySave           POST /discovery/papers: which record to save, and whether
                            to fetch its PDF. Only ids: the server looks the record up
                            itself and never takes metadata or URLs from the client.
    DiscoverySaveResponse   the new Library paper, and what happened to its PDF

Every metadata field may be null: the source didn't provide it. Nothing is filled in.
"""

import re
import uuid
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, field_validator, model_validator

from app.schemas.papers import PaperRead

SourceName = Literal["openalex", "arxiv"]
SearchMode = Literal["topic", "title", "author", "keywords"]
SortOrder = Literal["relevance", "newest", "most_cited"]
PdfStatus = Literal["saved", "not_requested", "not_available", "failed"]
# Mirrors services/discovery.py (schemas import nothing from app: ARCHITECTURE §4.2).
MAX_PER_PAGE = 50
MAX_RESULTS = 1000
SORTS_BY_SOURCE: dict[str, frozenset[str]] = {
    "openalex": frozenset({"relevance", "newest", "most_cited"}),
    "arxiv": frozenset({"relevance", "newest"}),  # arXiv has no citation counts
}
QueryText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
SourceId = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64, pattern=r"^[A-Za-z0-9.\-/]+$")]


class DiscoverySearchParams(BaseModel):
    source: SourceName = Field(default="openalex", description="openalex: every field, journals and preprints; arxiv: preprints")
    q: QueryText = Field(description="What to search for")
    mode: SearchMode = Field(
        default="topic",
        description="topic: anywhere the source searches, by relevance; title; author: a name; "
        "keywords: every word in the title or abstract",
    )
    sort: SortOrder = Field(default="relevance", description="most_cited: OpenAlex only")
    page: int = Field(default=1, ge=1)
    per_page: int = Field(default=20, ge=1, le=MAX_PER_PAGE)

    @field_validator("q")
    @classmethod
    def has_words(cls, value: str) -> str:
        if not re.search(r"\w", value):
            raise ValueError("Search for words or names, not only punctuation")
        return value

    @model_validator(mode="after")
    def within_limits(self) -> "DiscoverySearchParams":
        if self.sort not in SORTS_BY_SOURCE[self.source]:
            raise ValueError(f"{self.source} can't sort by {self.sort}")
        if self.page * self.per_page > MAX_RESULTS:
            raise ValueError(f"Results are limited to the first {MAX_RESULTS}: refine the search instead of paging further")
        return self


class DiscoveryResult(BaseModel):
    source: SourceName
    source_id: str = Field(description="The source's id: an OpenAlex work id (W…) or an arXiv id")
    title: str
    authors: list[str]
    authors_truncated: bool = Field(description="The source listed only the first authors")
    abstract: str | None
    publication_date: str | None = Field(description="YYYY-MM-DD as the source gives it (arXiv: first submission)")
    publication_year: int | None
    venue: str | None = Field(description="Journal or conference; for arXiv, the authors' journal reference")
    doi: str | None
    arxiv_id: str | None
    openalex_id: str | None
    url: str | None = Field(description="The paper's page at the source or publisher")
    pdf_url: str | None = Field(description="Where the source says a PDF is; checked only when saved")
    open_access: bool | None
    cited_by_count: int | None = Field(description="OpenAlex's citation count; null for arXiv")
    kind: str | None = Field(description="The source's type: article, preprint, book-chapter…")
    library_paper_id: uuid.UUID | None = Field(description="The Library paper with the same DOI, arXiv or OpenAlex id")


class DiscoverySearchResponse(BaseModel):
    source: SourceName
    mode: SearchMode
    query: str
    sort: SortOrder
    page: int
    per_page: int
    total: int = Field(description="How many works the source says match")
    reachable: int = Field(description=f"How many of them paging can reach (at most {MAX_RESULTS})")
    has_more: bool
    skipped: int = Field(description="Records on this page left out because the source gave no title")
    cached: bool = Field(description="Served from the server's cache: no request to the source")
    results: list[DiscoveryResult]


class DiscoverySave(BaseModel):
    source: SourceName
    source_id: SourceId
    include_pdf: bool = Field(default=False, description="Also download the PDF the source lists, if any")
    workspace_id: uuid.UUID | None = Field(default=None, description="Also link the paper to this workspace")


class DiscoverySaveResponse(BaseModel):
    paper: PaperRead
    pdf_status: PdfStatus = Field(
        description="saved: downloaded and queued for text extraction; not_requested; "
        "not_available: the source lists no PDF; failed: the link didn't give a PDF (see pdf_detail)"
    )
    pdf_detail: str | None
