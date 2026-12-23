"""Research gap synthesis (docs/ARCHITECTURE.md §4.17, §6.17).

    GET    /api/v1/gap-analyses        the user's gap analyses, newest first (summaries)
    POST   /api/v1/gap-analyses        2–10 analyzed papers or a workspace: one LLM request, store, return
    GET    /api/v1/gap-analyses/{id}   a stored gap analysis, with `stale`
    DELETE /api/v1/gap-analyses/{id}

Running it again on the same papers replaces their gap analysis (same id). Synchronous;
a failure stores nothing.
"""

import uuid

from fastapi import APIRouter, Response, status

from app.api.deps import CurrentUser, DbSession, LLMDep, SettingsDep
from app.models import GapAnalysis
from app.schemas.common import ErrorResponse
from app.schemas.gap_analysis import (
    Corpus,
    Gap,
    GapAnalysisCreate,
    GapAnalysisList,
    GapAnalysisResponse,
    GapAnalysisSummary,
    GapPaper,
    PaperStated,
)
from app.schemas.paper_comparison import ComparisonPassage
from app.services import research_gaps
from app.services.research_gaps import StaleReason

router = APIRouter(prefix="/gap-analyses", tags=["research gaps"])


def _error(description: str) -> dict:
    return {"model": ErrorResponse, "description": description}


@router.get("", response_model=GapAnalysisList)
def list_gap_analyses(db: DbSession, user: CurrentUser) -> GapAnalysisList:
    return GapAnalysisList(
        items=[
            GapAnalysisSummary(
                id=a.id,
                papers=[GapPaper.model_validate(p) for p in a.result["papers"]],
                workspace=a.result["corpus"]["workspace"],
                generated_at=a.generated_at,
                model=a.model,
                stale=stale,
                counts={level: sum(g["status"] == level for g in a.result["gaps"]) for level in ("stated", "pattern", "hypothesis")},
            )
            for a, stale in research_gaps.list_gap_analyses(db, user.id)
        ]
    )


@router.post(
    "",
    response_model=GapAnalysisResponse,
    responses={
        status.HTTP_404_NOT_FOUND: _error("A paper or the workspace isn't the user's"),
        status.HTTP_409_CONFLICT: _error("A paper isn't analyzed, or the workspace has too few or too many analyzed papers"),
        status.HTTP_429_TOO_MANY_REQUESTS: _error("The language model's rate limit or daily quota (see Retry-After)"),
        status.HTTP_502_BAD_GATEWAY: _error("The model's output was cut off or didn't match the schema"),
        status.HTTP_503_SERVICE_UNAVAILABLE: _error("The language model is unavailable"),
    },
)
def create_gap_analysis(body: GapAnalysisCreate, db: DbSession, user: CurrentUser, settings: SettingsDep, llm: LLMDep) -> GapAnalysisResponse:
    """Find possible research gaps across the papers' stored analyses (one LLM request) and
    store the result, replacing an earlier gap analysis of the same papers."""
    analysis = research_gaps.find_gaps(
        db, llm, user.id, paper_ids=body.paper_ids, workspace_id=body.workspace_id, max_context_chars=settings.gap_max_context_chars
    )
    return _response(analysis, None)


@router.get("/{gap_analysis_id}", response_model=GapAnalysisResponse, responses={status.HTTP_404_NOT_FOUND: _error("No such gap analysis")})
def get_gap_analysis(gap_analysis_id: uuid.UUID, db: DbSession, user: CurrentUser) -> GapAnalysisResponse:
    return _response(*research_gaps.get_gap_analysis(db, user.id, gap_analysis_id))


@router.delete("/{gap_analysis_id}", status_code=status.HTTP_204_NO_CONTENT, responses={status.HTTP_404_NOT_FOUND: _error("No such gap analysis")})
def delete_gap_analysis(gap_analysis_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Response:
    research_gaps.delete_gap_analysis(db, user.id, gap_analysis_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _response(a: GapAnalysis, stale: StaleReason | None) -> GapAnalysisResponse:
    return GapAnalysisResponse(
        id=a.id,
        papers=[GapPaper.model_validate(p) for p in a.result["papers"]],
        corpus=Corpus.model_validate(a.result["corpus"]),
        gaps=[Gap.model_validate(g) for g in a.result["gaps"]],
        stated=[PaperStated.model_validate(s) for s in a.result["stated"]],
        passages={letter: [ComparisonPassage.model_validate(p) for p in ps] for letter, ps in a.passages.items()},
        model=a.model,
        finder_version=a.finder_version,
        generated_at=a.generated_at,
        stale=stale,
        usage={"input_tokens": a.input_tokens, "output_tokens": a.output_tokens, "latency_ms": a.latency_ms},
    )
