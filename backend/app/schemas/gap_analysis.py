"""Request and response schemas for /api/v1/gap-analyses (research gap synthesis).

A gap analysis is built from the papers' stored analyses. Each gap carries:
  kind    what it is: repeated limitation, underexplored direction, methodological
          weakness, conflicting findings, research opportunity
  level   how it is known, checked in code and only ever lowered from the model's claim:
            stated      the papers say it (their analyses record it as stated)
            pattern     inferred across two or more papers
            hypothesis  a suggestion: not established
  status  the level, or unsupported (failed a check: never shown as a gap)
The corpus is the user's selection, a handful of papers, never the literature: a gap
here means "not addressed in these papers" (docs/ARCHITECTURE.md §6.17).
"""

import uuid
from datetime import datetime
from typing import Literal, Self

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas.paper_comparison import ComparisonPassage, SourceRef

GapKind = Literal["repeated_limitation", "underexplored_direction", "methodological_weakness", "conflicting_findings", "opportunity"]
Level = Literal["stated", "pattern", "hypothesis"]
StaleReason = Literal["finder_changed", "paper_removed", "analysis_changed", "workspace_changed"]
Problem = Literal["no_valid_sources", "needs_two_papers", "named_paper_not_cited"]


class GapAnalysisCreate(BaseModel):
    paper_ids: list[uuid.UUID] | None = Field(
        default=None, min_length=2, max_length=10, description="2–10 analyzed papers, in the order to letter them A, B, …"
    )
    workspace_id: uuid.UUID | None = Field(default=None, description="Or: a workspace, whose analyzed papers are the corpus (oldest first)")

    @field_validator("paper_ids")
    @classmethod
    def distinct(cls, value: list[uuid.UUID] | None) -> list[uuid.UUID] | None:
        if value is not None and len(set(value)) != len(value):
            raise ValueError("Each paper can be included only once.")
        return value

    @model_validator(mode="after")
    def one_corpus(self) -> Self:
        if (self.paper_ids is None) == (self.workspace_id is None):
            raise ValueError("Give either paper_ids or workspace_id.")
        return self


class GapPaper(BaseModel):
    letter: str
    paper_id: uuid.UUID
    title: str
    publication_year: int | None
    analysis_generated_at: datetime = Field(description="The analysis the gap analysis was built from")
    analysis_stale: str | None = Field(description="Whether that analysis was out of date when used")


class CorpusAspect(BaseModel):
    key: str
    title: str
    found: list[str] = Field(description="Letters of the papers whose analysis has something for this aspect")


class LeftOutPaper(BaseModel):
    paper_id: uuid.UUID
    title: str


class Corpus(BaseModel):
    size: int
    workspace: dict[str, str] | None = Field(description="{id, name} of the workspace it came from, if any")
    not_analyzed: list[LeftOutPaper] = Field(description="The workspace's papers left out: no analysis yet")
    years: list[int] | None = Field(description="[earliest, latest] publication year, when known")
    aspects: list[CorpusAspect]
    passages_supplied: int
    passages_omitted: int = Field(description="Cited passages left out to fit the context budget")


class Adjustment(BaseModel):
    from_: Level = Field(alias="from", description="The level the model claimed")
    reason: Literal["opportunity_is_hypothesis", "not_stated_in_cited_passages", "one_paper_cited"]
    papers: list[str] = Field(description="The papers the reason is about")


class Gap(BaseModel):
    kind: GapKind
    title: str
    description: str
    rationale: str = Field(description="Why the evidence points to it (the model's explanation)")
    research_question: str | None
    search_query: str | None = Field(description="Keywords to check the wider literature (Research Discovery)")
    basis: Level = Field(description="What the model claimed")
    level: Level = Field(description="The checked level: never higher than the claim")
    status: Literal["stated", "pattern", "hypothesis", "unsupported"]
    adjustment: Adjustment | None = Field(description="Why the level is lower than the model's claim")
    papers: list[str] = Field(description="Letters of the papers it involves (cited or named)")
    sources: list[SourceRef]
    invalid_sources: list[str]
    problems: list[Problem] = Field(description="Why it's unsupported (empty otherwise)")
    uncited_papers: list[str]
    overclaims: list[str] = Field(description="Wording that claims more than these papers can show")
    speaks_for_all: bool = Field(description="It describes every paper in the set but cites fewer of them")
    miscounts: list[str] = Field(description='Phrases that count the papers wrongly ("these five papers" of four)')
    unmatched_numbers: list[str]
    unmatched_quotes: list[str]


class StatedItem(BaseModel):
    text: str
    label: str | None
    sources: list[int]
    unmatched_numbers: list[str]
    unmatched_quotes: list[str]


class PaperStated(BaseModel):
    letter: str
    limitations: list[StatedItem]
    future_directions: list[StatedItem]


class GapAnalysisResponse(BaseModel):
    id: uuid.UUID
    papers: list[GapPaper]
    corpus: Corpus
    gaps: list[Gap]
    stated: list[PaperStated] = Field(description="Each paper's own limitations and future work, from its analysis (no synthesis)")
    passages: dict[str, list[ComparisonPassage]] = Field(description="Per paper letter, the passages shown")
    model: str
    finder_version: int
    generated_at: datetime
    stale: StaleReason | None
    checked: list[str] = Field(
        default=[
            "sources_refer_to_supplied_passages",
            "each_named_paper_is_cited",
            "repeated_limitations_and_conflicts_cite_two_papers",
            "stated_level_rests_on_stated_analysis_items",
            "pattern_level_cites_two_papers",
            "wording_kept_to_the_corpus",
            "claims_about_every_paper_cite_every_paper",
            "numbers_and_quotes_appear_in_cited_passages",
        ],
        description="What was verified mechanically. Whether a gap is real in the field is NOT verified: the corpus is a small selection",
    )
    usage: dict[str, int | None]


class GapAnalysisSummary(BaseModel):
    id: uuid.UUID
    papers: list[GapPaper]
    workspace: dict[str, str] | None
    generated_at: datetime
    model: str
    stale: StaleReason | None
    counts: dict[str, int] = Field(description="Shown gaps by level: stated, pattern, hypothesis")


class GapAnalysisList(BaseModel):
    items: list[GapAnalysisSummary]
