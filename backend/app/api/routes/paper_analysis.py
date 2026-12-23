"""Structured paper analysis (docs/ARCHITECTURE.md §4.14, §6.14).

    GET  /api/v1/analyses               the user's analyses, newest first (summaries)
    GET  /api/v1/papers/{id}/analysis   the stored analysis (404 if none yet), with `stale`
    POST /api/v1/papers/{id}/analysis   analyze now (one LLM request), store, return it

Generating is synchronous: one request of ~10–30 s. A failure stores nothing, so the
previous analysis stays.
"""

import uuid

from fastapi import APIRouter, status

from app.api.deps import CurrentUser, DbSession, EmbedderDep, LLMDep, SettingsDep
from app.models import PaperAnalysis
from app.schemas.common import ErrorResponse
from app.schemas.paper_analysis import (
    AnalysisCoverage,
    AnalysisList,
    AnalysisPassage,
    AnalysisResponse,
    AnalysisSection,
    AnalysisSummary,
)
from app.services import citations, paper_analysis
from app.services import papers as paper_service
from app.services.errors import NotFoundError

router = APIRouter(prefix="/papers", tags=["analysis"])
list_router = APIRouter(prefix="/analyses", tags=["analysis"])


def _error(description: str) -> dict:
    return {"model": ErrorResponse, "description": description}


@list_router.get("", response_model=AnalysisList)
def list_analyses(db: DbSession, user: CurrentUser) -> AnalysisList:
    """Which of the user's papers have an analysis, and whether it's current."""
    return AnalysisList(
        items=[
            AnalysisSummary(
                paper_id=analysis.paper_id,
                generated_at=analysis.generated_at,
                model=analysis.model,
                stale=stale,
                sections_found=sum(s["status"] == "found" for s in analysis.result["sections"]),
            )
            for analysis, stale in paper_analysis.list_analyses(db, user.id)
        ]
    )


@router.get(
    "/{paper_id}/analysis",
    response_model=AnalysisResponse,
    responses={status.HTTP_404_NOT_FOUND: _error("No such paper for this user, or it hasn't been analyzed yet")},
)
def get_analysis(paper_id: uuid.UUID, db: DbSession, user: CurrentUser) -> AnalysisResponse:
    """The paper's stored analysis, without calling the model. `stale` says if it's out of date."""
    analysis, stale = paper_analysis.get_analysis(db, user.id, paper_id)
    if analysis is None:
        raise NotFoundError("This paper hasn't been analyzed yet.")
    return _response(analysis, paper_service.get_paper(db, user.id, paper_id).title, stale)


@router.post(
    "/{paper_id}/analysis",
    response_model=AnalysisResponse,
    responses={
        status.HTTP_404_NOT_FOUND: _error("No such paper for this user"),
        status.HTTP_409_CONFLICT: _error("The paper isn't ready (still processing, failed, no text)"),
        status.HTTP_429_TOO_MANY_REQUESTS: _error("The language model's rate limit or daily quota (see Retry-After)"),
        status.HTTP_502_BAD_GATEWAY: _error("The model's output was cut off or didn't match the schema"),
        status.HTTP_503_SERVICE_UNAVAILABLE: _error("The language model or embedding model is unavailable"),
    },
)
def create_analysis(
    paper_id: uuid.UUID, db: DbSession, user: CurrentUser, settings: SettingsDep, embedder: EmbedderDep, llm: LLMDep
) -> AnalysisResponse:
    """Analyze the paper from its own passages (one LLM request) and store the result,
    replacing the previous analysis."""
    analysis = paper_analysis.analyze_paper(
        db,
        embedder,
        llm,
        user.id,
        paper_id,
        top_k_per_aspect=settings.analysis_top_k_per_aspect,
        min_similarity=settings.analysis_min_similarity,
        max_context_chars=settings.analysis_max_context_chars,
    )
    return _response(analysis, paper_service.get_paper(db, user.id, paper_id).title, None)


def _response(analysis: PaperAnalysis, title: str, stale: paper_analysis.StaleReason | None) -> AnalysisResponse:
    return AnalysisResponse(
        paper_id=analysis.paper_id,
        paper_title=title,
        sections=[AnalysisSection.model_validate(s) for s in analysis.result["sections"]],
        passages=[
            AnalysisPassage(**p, page_label=citations.page_label(p["start_page"], p["end_page"])) for p in analysis.passages
        ],
        coverage=AnalysisCoverage.model_validate(analysis.result["coverage"]),
        model=analysis.model,
        analyzer_version=analysis.analyzer_version,
        generated_at=analysis.generated_at,
        stale=stale,
        usage={"input_tokens": analysis.input_tokens, "output_tokens": analysis.output_tokens, "latency_ms": analysis.latency_ms},
    )
