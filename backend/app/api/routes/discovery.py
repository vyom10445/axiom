"""Research discovery (docs/ARCHITECTURE.md §4.16, §6.16).

    GET  /api/v1/discovery/search   search OpenAlex or arXiv; results say which papers are
                                    already in the Library
    POST /api/v1/discovery/papers   save one result to the Library (and its PDF, if asked)

Searching calls an external service: its failures are SourceErrors, mapped by
api/errors.py to 429 (+ Retry-After), 503, 504 or 502 with {detail, code}.
A saved PDF goes through the same background processing as an upload: text
extraction, then embeddings.
"""

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Query, Request, Response, status

from app.api.deps import CurrentUser, DbSession, DiscoveryDep, EmbedderDep, SessionScopeDep, SettingsDep, StorageDep
from app.schemas.common import ErrorResponse
from app.schemas.discovery import (
    DiscoveryResult,
    DiscoverySave,
    DiscoverySaveResponse,
    DiscoverySearchParams,
    DiscoverySearchResponse,
)
from app.schemas.papers import PaperRead
from app.services import discovery, paper_embedding, paper_processing
from app.services.discovery import SearchQuery

router = APIRouter(prefix="/discovery", tags=["discovery"])


def _error(description: str) -> dict:
    return {"model": ErrorResponse, "description": description}


SOURCE_ERRORS: dict[int | str, dict] = {
    429: _error("The source's rate limit or daily budget (Retry-After says when to try again)"),
    502: _error("The source answered with something Axiom couldn't read"),
    503: _error("The source is unavailable"),
    504: _error("The source didn't answer in time"),
}


@router.get("/search", response_model=DiscoverySearchResponse, responses=SOURCE_ERRORS)
def search(
    params: Annotated[DiscoverySearchParams, Query()], db: DbSession, user: CurrentUser, sources: DiscoveryDep
) -> DiscoverySearchResponse:
    query = SearchQuery(text=params.q, mode=params.mode, sort=params.sort, page=params.page, per_page=params.per_page)
    page, matches, cached = discovery.search(db, sources, user.id, params.source, query)
    reachable = min(page.total, discovery.MAX_RESULTS)
    return DiscoverySearchResponse(
        source=params.source,
        mode=params.mode,
        query=params.q,
        sort=params.sort,
        page=params.page,
        per_page=params.per_page,
        total=page.total,
        reachable=reachable,
        has_more=params.page * params.per_page < reachable and bool(page.results or page.skipped),
        skipped=page.skipped,
        cached=cached,
        results=[
            DiscoveryResult(
                **{name: getattr(record, name) for name in DiscoveryResult.model_fields if name != "library_paper_id"}
                | {"authors": list(record.authors)},
                library_paper_id=matches.get(record.source_id),
            )
            for record in page.results
        ],
    )


@router.post(
    "/papers",
    status_code=status.HTTP_201_CREATED,
    response_model=DiscoverySaveResponse,
    responses={
        404: _error("The source has no such paper, or the workspace doesn't exist"),
        409: _error("The paper (or its PDF) is already in your Library"),
        **SOURCE_ERRORS,
    },
)
def save_paper(
    body: DiscoverySave,
    db: DbSession,
    user: CurrentUser,
    settings: SettingsDep,
    sources: DiscoveryDep,
    storage: StorageDep,
    session_scope: SessionScopeDep,
    embedder: EmbedderDep,
    background_tasks: BackgroundTasks,
    request: Request,
    response: Response,
) -> DiscoverySaveResponse:
    result = discovery.save_paper(
        db,
        storage,
        sources,
        user.id,
        body.source,
        body.source_id,
        include_pdf=body.include_pdf,
        max_bytes=settings.max_upload_bytes,
        workspace_id=body.workspace_id,
    )
    paper = result.paper
    response.headers["Location"] = str(request.url_for("get_paper", paper_id=str(paper.id)))
    if paper.file is not None:  # the same processing as an upload (routes/papers.upload_paper)
        background_tasks.add_task(
            paper_processing.run_extraction, session_scope, storage, paper.file.id, paper_processing.chunking_config(settings)
        )
        background_tasks.add_task(paper_embedding.run_embedding, session_scope, embedder, paper.file.id)
    return DiscoverySaveResponse(paper=PaperRead.model_validate(paper), pdf_status=result.pdf_status, pdf_detail=result.pdf_detail)
