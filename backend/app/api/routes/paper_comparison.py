"""Multi-paper comparison (docs/ARCHITECTURE.md §4.15, §6.15).

    GET    /api/v1/comparisons        the user's comparisons, newest first (summaries)
    POST   /api/v1/comparisons        compare 2–5 analyzed papers (one LLM request), store, return
    GET    /api/v1/comparisons/{id}   a stored comparison, with `stale`
    DELETE /api/v1/comparisons/{id}

Comparing the same set of papers again replaces its comparison (same id). Synchronous;
a failure stores nothing.
"""

import uuid

from fastapi import APIRouter, Response, status

from app.api.deps import CurrentUser, DbSession, LLMDep, SettingsDep
from app.models import PaperComparison
from app.schemas.common import ErrorResponse
from app.schemas.paper_comparison import (
    ComparedPaper,
    ComparisonCreate,
    ComparisonCoverage,
    ComparisonDimension,
    ComparisonList,
    ComparisonPassage,
    ComparisonResponse,
    ComparisonSummary,
)
from app.services import paper_comparison
from app.services.paper_comparison import StaleReason

router = APIRouter(prefix="/comparisons", tags=["comparison"])


def _error(description: str) -> dict:
    return {"model": ErrorResponse, "description": description}


@router.get("", response_model=ComparisonList)
def list_comparisons(db: DbSession, user: CurrentUser) -> ComparisonList:
    return ComparisonList(
        items=[
            ComparisonSummary(
                id=c.id,
                papers=[ComparedPaper.model_validate(p) for p in c.result["papers"]],
                generated_at=c.generated_at,
                model=c.model,
                stale=stale,
                counts={
                    kind: sum(s["kind"] == kind and s["status"] != "unsupported" for d in c.result["dimensions"] for s in d["statements"])
                    for kind in ("similarity", "difference", "conflict")
                },
            )
            for c, stale in paper_comparison.list_comparisons(db, user.id)
        ]
    )


@router.post(
    "",
    response_model=ComparisonResponse,
    responses={
        status.HTTP_404_NOT_FOUND: _error("A paper isn't the user's"),
        status.HTTP_409_CONFLICT: _error("A paper hasn't been analyzed yet"),
        status.HTTP_429_TOO_MANY_REQUESTS: _error("The language model's rate limit or daily quota (see Retry-After)"),
        status.HTTP_502_BAD_GATEWAY: _error("The model's output was cut off or didn't match the schema"),
        status.HTTP_503_SERVICE_UNAVAILABLE: _error("The language model is unavailable"),
    },
)
def create_comparison(body: ComparisonCreate, db: DbSession, user: CurrentUser, settings: SettingsDep, llm: LLMDep) -> ComparisonResponse:
    """Compare the papers from their stored analyses (one LLM request) and store the
    result, replacing an earlier comparison of the same papers."""
    comparison = paper_comparison.compare_papers(
        db, llm, user.id, body.paper_ids, max_context_chars=settings.comparison_max_context_chars
    )
    return _response(comparison, None)


@router.get("/{comparison_id}", response_model=ComparisonResponse, responses={status.HTTP_404_NOT_FOUND: _error("No such comparison")})
def get_comparison(comparison_id: uuid.UUID, db: DbSession, user: CurrentUser) -> ComparisonResponse:
    return _response(*paper_comparison.get_comparison(db, user.id, comparison_id))


@router.delete("/{comparison_id}", status_code=status.HTTP_204_NO_CONTENT, responses={status.HTTP_404_NOT_FOUND: _error("No such comparison")})
def delete_comparison(comparison_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Response:
    paper_comparison.delete_comparison(db, user.id, comparison_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _response(c: PaperComparison, stale: StaleReason | None) -> ComparisonResponse:
    return ComparisonResponse(
        id=c.id,
        papers=[ComparedPaper.model_validate(p) for p in c.result["papers"]],
        dimensions=[ComparisonDimension.model_validate(d) for d in c.result["dimensions"]],
        passages={letter: [ComparisonPassage.model_validate(p) for p in ps] for letter, ps in c.passages.items()},
        coverage=ComparisonCoverage.model_validate(c.result["coverage"]),
        model=c.model,
        comparator_version=c.comparator_version,
        generated_at=c.generated_at,
        stale=stale,
        usage={"input_tokens": c.input_tokens, "output_tokens": c.output_tokens, "latency_ms": c.latency_ms},
    )
