"""Request and response schemas for POST /api/v1/search (semantic retrieval).

    SearchRequest   the question, the scope (papers and/or a workspace), top_k and
                    an optional relevance cut-off
    SearchResponse  the matching chunks, best first, with where they are in the paper,
                    plus how much was searched and which papers couldn't be
"""

import uuid
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

# A question, not a document: the model reads at most 512 tokens anyway.
QueryText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]

# Why a paper in scope wasn't searched (services/retrieval.py: UnsearchableReason;
# schemas import nothing from app, so the vocabulary is repeated here, as for statuses).
UnsearchableReason = Literal[
    "no_file", "not_extracted", "no_text", "embedding_pending", "embedding_failed", "outdated_model"
]

MAX_TOP_K = 50
MAX_PAPER_IDS = 100


class SearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: QueryText = Field(description="A question or description of what to find, in natural language")
    paper_ids: list[uuid.UUID] | None = Field(
        default=None,
        min_length=1,
        max_length=MAX_PAPER_IDS,
        description="Search only these papers (one for 'within this paper'). Omit for the whole Library",
    )
    workspace_id: uuid.UUID | None = Field(
        default=None, description="Search only papers in this workspace (with paper_ids: papers in both)"
    )
    top_k: int = Field(default=8, ge=1, le=MAX_TOP_K, description="How many chunks to return at most")
    min_similarity: float | None = Field(
        default=None,
        ge=-1.0,
        le=1.0,
        description="Leave out matches scoring below this cosine similarity. Omit for the server's calibrated default",
    )

    @field_validator("paper_ids")
    @classmethod
    def unique_ids(cls, value: list[uuid.UUID] | None) -> list[uuid.UUID] | None:
        return list(dict.fromkeys(value)) if value is not None else None  # keep order, drop repeats


class SearchHitRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    rank: int = Field(description="1 for the best match")
    similarity: float = Field(
        description="Cosine similarity between the query and the chunk (1 − pgvector cosine distance), "
        "in [-1, 1]. Comparable only between results of the same model"
    )
    paper_id: uuid.UUID
    paper_title: str
    chunk_index: int
    text: str
    section: str | None
    start_page: int
    start_offset: int
    end_page: int
    end_offset: int
    token_count: int


class UnsearchablePaperRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    paper_id: uuid.UUID
    title: str
    reason: UnsearchableReason


class SearchResponse(BaseModel):
    query: str
    model: str = Field(description="The embedding model (name@revision) that compared query and chunks")
    top_k: int
    min_similarity: float
    results: list[SearchHitRead] = Field(description="Best first; empty when nothing scored above min_similarity")
    below_threshold: int = Field(description="Top-k matches left out for scoring below min_similarity")
    searched_paper_count: int
    searched_chunk_count: int
    unsearchable: list[UnsearchablePaperRead] = Field(
        description="Papers in scope that weren't searched, and why (not processed yet, failed, …)"
    )
