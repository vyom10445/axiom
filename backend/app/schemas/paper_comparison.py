"""Request and response schemas for /api/v1/comparisons (multi-paper comparison).

A comparison is built from the papers' stored analyses. Per dimension:
  cells       each paper's supported analysis items, or not_found (missing information,
              decided by the analyses, never by the model)
  statements  similarities, differences and conflicts, each with its status:
                stated / inferred  cites real passages of every paper it involves (≥ 2)
                unsupported        failed a check (see `problems`): never shown as a finding
Statements are the model's comparison, attributed to passages; only the existence of
those passages and the numbers and quotes in them are checked (docs/ARCHITECTURE.md §6.15).
"""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.paper_analysis import AnalysisPassage

StaleReason = Literal["comparator_changed", "paper_removed", "analysis_changed"]
Problem = Literal["no_valid_sources", "one_paper_cited", "named_paper_not_cited", "paper_has_nothing_for_this_aspect"]


class ComparisonCreate(BaseModel):
    paper_ids: list[uuid.UUID] = Field(min_length=2, max_length=5, description="2–5 analyzed papers, in the order to letter them A, B, …")

    @field_validator("paper_ids")
    @classmethod
    def distinct(cls, value: list[uuid.UUID]) -> list[uuid.UUID]:
        if len(set(value)) != len(value):
            raise ValueError("Each paper can be compared only once.")
        return value


class ComparedPaper(BaseModel):
    letter: str
    paper_id: uuid.UUID
    title: str
    publication_year: int | None
    analysis_generated_at: datetime = Field(description="The analysis the comparison was built from")
    analysis_stale: str | None = Field(description="Whether that analysis was out of date when compared")


class CellItem(BaseModel):
    text: str
    label: str | None
    status: Literal["stated", "inferred"]
    sources: list[int] = Field(description="Passage numbers of this paper (see `passages[letter]`)")
    unmatched_numbers: list[str]
    unmatched_quotes: list[str]


class ComparisonCell(BaseModel):
    letter: str
    status: Literal["found", "not_found"] = Field(description="not_found: the paper's analysis found nothing for this dimension")
    items: list[CellItem]


class SourceRef(BaseModel):
    letter: str
    number: int


class ComparisonStatement(BaseModel):
    kind: Literal["similarity", "difference", "conflict"]
    text: str
    basis: Literal["stated", "inferred"] = Field(description="What the model said about it")
    status: Literal["stated", "inferred", "unsupported"]
    papers: list[str] = Field(description="Letters of the papers it involves (cited or named)")
    sources: list[SourceRef] = Field(description="Valid passages it cites")
    invalid_sources: list[str] = Field(description="Cited ids that weren't supplied passages")
    problems: list[Problem] = Field(description="Why it's unsupported (empty otherwise)")
    uncited_papers: list[str] = Field(description="Papers it names without citing them")
    absent_papers: list[str] = Field(description="Papers it involves whose analysis found nothing for this dimension")
    unmatched_numbers: list[str] = Field(description="Numbers found in none of its cited passages")
    unmatched_quotes: list[str]


class ComparisonDimension(BaseModel):
    key: str
    title: str
    aspect: str = Field(description="The analysis section it's built from")
    comparable: bool = Field(description="At least two papers have something for it")
    cells: list[ComparisonCell]
    statements: list[ComparisonStatement]
    note: str | None = Field(description="The model's note when it found nothing to compare")


class ComparisonPassage(AnalysisPassage):
    supplied: bool = Field(description="Sent to the model (statements can cite only these)")


class ComparisonCoverage(BaseModel):
    passages_supplied: int
    passages_omitted: int = Field(description="Cited passages left out to fit the context budget")


class ComparisonResponse(BaseModel):
    id: uuid.UUID
    papers: list[ComparedPaper]
    dimensions: list[ComparisonDimension]
    passages: dict[str, list[ComparisonPassage]] = Field(description="Per paper letter, the passages shown")
    coverage: ComparisonCoverage
    model: str
    comparator_version: int
    generated_at: datetime
    stale: StaleReason | None
    checked: list[str] = Field(
        default=[
            "sources_refer_to_supplied_passages",
            "each_involved_paper_is_cited",
            "papers_missing_the_aspect_are_not_compared",
            "numbers_and_quotes_appear_in_cited_passages",
        ],
        description="What was verified mechanically. Whether the passages support the comparison is NOT verified",
    )
    usage: dict[str, int | None]


class ComparisonSummary(BaseModel):
    id: uuid.UUID
    papers: list[ComparedPaper]
    generated_at: datetime
    model: str
    stale: StaleReason | None
    counts: dict[str, int] = Field(description="Shown statements by kind: similarity, difference, conflict")


class ComparisonList(BaseModel):
    items: list[ComparisonSummary]
