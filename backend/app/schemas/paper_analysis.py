"""Response schemas for /api/v1/papers/{id}/analysis (structured paper analysis).

The analysis is ten sections. Each item carries its evidence status:
  stated       the model says the paper states it, citing real passages
  inferred     the model's reading of the passages: an interpretation, not a finding
  unsupported  no valid citation: never present it as something the paper says
A section with status "not_found" means nothing was found *in the passages analyzed*;
`coverage` says how much of the paper that was. Citations are attributed by the model,
checked for existence, numbers and quotations only (docs/ARCHITECTURE.md §6.14).
"""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class AnalysisItem(BaseModel):
    text: str
    label: str | None = Field(description="Short name of a dataset, model, technique or metric")
    basis: Literal["stated", "inferred"] = Field(description="What the model said about the item")
    status: Literal["stated", "inferred", "unsupported"] = Field(
        description="stated / inferred with at least one valid citation; unsupported: none"
    )
    sources: list[int] = Field(description="Numbers of the passages it cites (see `passages`)")
    invalid_sources: list[int] = Field(description="Cited numbers that no passage has")
    unmatched_numbers: list[str] = Field(description="Numbers in the item found in none of its cited passages")
    unmatched_quotes: list[str] = Field(description="Quoted text not found verbatim in its cited passages")


class AnalysisSection(BaseModel):
    key: str
    title: str
    status: Literal["found", "not_found", "unsupported"] = Field(
        description="found: at least one stated or inferred item; not_found: no items; "
        "unsupported: items, but none cites a real passage"
    )
    not_found: str | None = Field(description="What wasn't found (in the passages analyzed)")
    items: list[AnalysisItem]


class AnalysisPassage(BaseModel):
    """A passage the analysis was made from: the source reference format of §6.13."""

    number: int
    chunk_index: int
    kind: Literal["retrieved", "abstract", "conclusion"]
    section: str | None
    page_label: str = Field(description='"p. 4" or "pp. 4–5" (PDF pages)')
    text: str
    start_page: int
    start_offset: int
    end_page: int
    end_offset: int


class AnalysisCoverage(BaseModel):
    passages_analyzed: int
    passages_omitted: int = Field(description="Relevant passages left out to fit the context budget")
    paper_chunks: int = Field(description="Passages the paper has in total")
    pages: list[int] = Field(description="PDF pages the analyzed passages come from")


class AnalysisResponse(BaseModel):
    paper_id: uuid.UUID
    paper_title: str
    sections: list[AnalysisSection]
    passages: list[AnalysisPassage]
    coverage: AnalysisCoverage
    model: str
    analyzer_version: int
    generated_at: datetime
    stale: Literal["analyzer_changed", "file_changed", "reprocessed", "embeddings_changed"] | None = Field(
        description="Why the analysis may be out of date; null when it's current"
    )
    checked: list[str] = Field(
        default=["sources_refer_to_supplied_passages", "numbers_and_quotes_appear_in_cited_passages"],
        description="What was verified mechanically. Whether each item is supported by its passages is NOT verified",
    )
    usage: dict[str, int | None]


class AnalysisSummary(BaseModel):
    """One stored analysis, without its content: for lists."""

    paper_id: uuid.UUID
    generated_at: datetime
    model: str
    stale: Literal["analyzer_changed", "file_changed", "reprocessed", "embeddings_changed"] | None
    sections_found: int = Field(description="Sections with at least one stated or inferred item (of 10)")


class AnalysisList(BaseModel):
    items: list[AnalysisSummary]
