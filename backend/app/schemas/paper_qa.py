"""Request and response schemas for POST /api/v1/papers/{id}/questions (paper Q&A).

The response carries the answer *and* the evidence: every passage that was shown to
the model, numbered as the answer cites it ([1], [2], …), with its pages, offsets and
section, so a client can show and link each citation. `grounding` reports the
mechanical checks on the citations; it is not a guarantee that the answer is true.

`blocks` is the answer split into claims (sentences), each with the passages *it*
cites (services/citations.py). A claim's `cited` status means the model attributed it,
not that the passage was verified to support it.
"""

import uuid
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

QuestionText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=1000)]


class QuestionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: QuestionText = Field(description="A question about this paper, in natural language")
    top_k: int | None = Field(default=None, ge=1, le=20, description="How many passages to retrieve (default QA_TOP_K)")


class AnswerSource(BaseModel):
    """A source reference: one passage of one paper, located by PDF page and character offsets."""

    number: int = Field(description="The [n] used in the answer")
    cited: bool = Field(description="The answer cites this passage. Show uncited passages as context, never as citations")
    paper_id: uuid.UUID
    paper_title: str
    page_label: str = Field(description='"p. 4" or "pp. 4–5": PDF page numbers (1-based), as the Reader numbers them')
    kind: Literal["retrieved", "abstract", "conclusion"] = Field(
        description="retrieved: found by similarity to the question; abstract / conclusion: always included, "
        "because papers state objectives, results and limitations there"
    )
    similarity: float | None = Field(description="Cosine similarity to the question; null for an abstract/conclusion passage not retrieved")
    chunk_index: int
    text: str
    section: str | None
    start_page: int
    start_offset: int
    end_page: int
    end_offset: int


class Grounding(BaseModel):
    checked: list[str] = Field(
        default=["citations_refer_to_supplied_passages"],
        examples=[["citations_refer_to_supplied_passages", "cited_numbers_and_quotes_appear_in_cited_passages"]],
        description="What was verified mechanically. Whether each claim is supported by the passage it cites is NOT verified",
    )
    cited_numbers: list[int] = Field(description="Valid passage numbers the answer cites, in order of first use")
    invalid_citations: list[int] = Field(description="Passage numbers cited that were never supplied (fabricated references)")
    uncited: bool = Field(description="The answer cites no passage and doesn't say the evidence is missing")
    says_insufficient: bool = Field(description="The answer states the paper doesn't contain enough information")


class AnswerClaim(BaseModel):
    text: str = Field(description="The sentence, with its [n] markers removed (light markdown kept: **bold**)")
    citations: list[int] = Field(description="Valid source numbers this claim cites")
    status: Literal["cited", "uncited", "insufficient", "no_claim"] = Field(
        description="cited: carries a citation (attributed by the model, not verified); uncited: asserts something "
        "with no citation, so it's unsupported as written; insufficient: says the paper lacks the information; "
        "no_claim: a heading or lead-in"
    )
    unmatched_numbers: list[str] = Field(description="Numbers in the claim found in none of its cited passages")
    unmatched_quotes: list[str] = Field(description="Quoted text not found verbatim in its cited passages")
    invalid_citations: list[int] = Field(description="Numbers it cites that weren't supplied")


class AnswerBlock(BaseModel):
    type: Literal["paragraph", "list_item", "heading"]
    depth: int = Field(description="List nesting, 0 = top level")
    number: int | None = Field(description='The item number of a "1." list item')
    claims: list[AnswerClaim]


class AttributionSummary(BaseModel):
    claims: int = Field(description="Claims that assert something (cited + uncited)")
    cited: int
    uncited: int
    insufficient: int
    with_unmatched_evidence: int = Field(description="Cited claims with a number or quotation not found in their cited passages")


class Usage(BaseModel):
    input_tokens: int | None
    output_tokens: int | None
    latency_ms: int | None


class AnswerResponse(BaseModel):
    paper_id: uuid.UUID
    question: str
    answer: str
    status: Literal["answered", "partial", "insufficient_evidence", "no_relevant_passages"] = Field(
        description="answered; partial: part answered with citations, the rest stated as not covered; "
        "insufficient_evidence: the model said the passages don't cover it; "
        "no_relevant_passages: nothing in the paper was similar enough, so the model wasn't asked"
    )
    sources: list[AnswerSource]
    grounding: Grounding
    model: str | None = Field(description="The LLM that answered; null when it wasn't called")
    truncated: bool = Field(description="The answer was cut off at the output limit")
    passages_retrieved: int
    passages_omitted: int = Field(description="Relevant passages left out to fit the context limit")
    below_threshold: int = Field(description="Retrieved passages too dissimilar to the question to be used")
    notes: list[str] = Field(description="Warnings to show with the answer (uncited, fabricated references, cut off, …)")
    blocks: list[AnswerBlock] = Field(description="The answer, claim by claim, with each claim's own citations")
    attribution: AttributionSummary
    usage: Usage
