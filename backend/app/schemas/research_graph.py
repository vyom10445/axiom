"""Schemas for the Research Graph (docs/ARCHITECTURE.md §4.18, §6.18).

    GET  /api/v1/graph                  the graph of the Library, or of `?workspace_id=`
    POST /api/v1/papers/{id}/openalex   link one paper to its OpenAlex work

Every edge carries its evidence, one entry per record it was drawn from:

    metadata   the paper's author list (`name` as printed, `origin`: where the field came from)
    analysis   an item of the paper's stored analysis (aspect, text, status, pages)
    openalex   OpenAlex's record (a topic's or keyword's `score`, or the cited `work_id`)
    pdf        the citing PDF's reference list (`matched`: arxiv_id | doi | title, `excerpt`)
"""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

NodeKind = Literal["paper", "author", "method", "dataset", "metric", "topic", "concept"]
EdgeKind = Literal["wrote", "uses", "compares", "dataset", "metric", "topic", "concept", "cites"]
OpenAlexStatus = Literal["found", "not_found", "not_linked", "no_identifier"]


class GraphEvidence(BaseModel):
    source: Literal["metadata", "analysis", "openalex", "pdf"]
    # metadata
    name: str | None = None
    position: int | None = None
    origin: str | None = Field(default=None, description="metadata_sources of the authors field: user, arxiv, pdf_text, …")
    # analysis
    aspect: str | None = None
    aspect_title: str | None = None
    label: str | None = None
    text: str | None = None
    status: Literal["stated", "inferred"] | None = None
    baseline: bool | None = Field(default=None, description="The item names it as a point of comparison")
    # openalex
    score: float | None = Field(default=None, description="OpenAlex's score for a topic or keyword (0–1)")
    primary: bool | None = Field(default=None, description="OpenAlex's primary topic for the work")
    work_id: str | None = None
    # pdf
    matched: Literal["arxiv_id", "doi", "title"] | None = None
    match: str | None = Field(default=None, description="The matched text, as the PDF has it")
    excerpt: str | None = None
    pages: list[str] = Field(default_factory=list, description='"p. 4" / "pp. 4–5" (PDF pages)')


class GraphOpenAlex(BaseModel):
    status: OpenAlexStatus = Field(
        description="found / not_found (looked up, no identifier matched) / not_linked (not looked up yet) / "
        "no_identifier (no DOI, arXiv id or OpenAlex id to look it up by)"
    )
    work_id: str | None = None
    matched_by: Literal["openalex_id", "doi", "arxiv_doi"] | None = None
    title: str | None = Field(default=None, description="OpenAlex's title for the matched work")
    references: int | None = Field(default=None, description="Works OpenAlex lists it as citing")
    fetched_at: datetime | None = None


class GraphPaper(BaseModel):
    year: int | None
    venue: str | None
    authors: list[str]
    analyzed: bool
    has_text: bool = Field(description="Its PDF's text is extracted")
    reference_list: bool = Field(description="A reference list was found in its PDF's text")
    openalex: GraphOpenAlex


class GraphTopic(BaseModel):
    subfield: str | None
    field: str | None


class GraphNode(BaseModel):
    id: str
    kind: NodeKind
    label: str
    paper_id: uuid.UUID | None
    names: list[str] = Field(description="Every spelling it was found under")
    papers: int = Field(description="How many papers of the graph it's linked to")
    paper: GraphPaper | None = None
    topic: GraphTopic | None = None


class GraphEdge(BaseModel):
    id: str
    kind: EdgeKind
    source: str
    target: str
    evidence: list[GraphEvidence]


class GraphWorkspace(BaseModel):
    id: uuid.UUID
    name: str


class GraphResponse(BaseModel):
    nodes: list[GraphNode]
    edges: list[GraphEdge]
    papers_in_scope: int
    truncated: bool = Field(description="More papers than the graph's limit: only the most recently added are included")
    max_papers: int
    workspace: GraphWorkspace | None


class OpenAlexLinkResponse(BaseModel):
    paper_id: uuid.UUID
    status: Literal["found", "not_found"]
    work_id: str | None
    matched_by: Literal["openalex_id", "doi", "arxiv_doi"] | None
    title: str | None
    topics: int
    keywords: int
    references: int
    fetched_at: datetime
