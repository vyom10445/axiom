"""Paper routes: PDF upload and controlled retrieval under /api/v1/papers.

    GET    /papers                list (page): ?workspace_id= &status= &q= &sort= → 200 | 404 | 422
    POST   /papers/upload         multipart upload → 201 + Location | 404 | 409 | 413 | 415 | 422 | 503
    GET    /papers/{id}           paper metadata + processing state → 200 | 404
    PATCH  /papers/{id}           edit bibliographic fields (they become the user's) → 200 | 404 | 409 | 422
    DELETE /papers/{id}           delete the paper, its extracted text, links and stored PDF → 204 | 404
    PUT    /papers/{id}/workspaces/{workspace_id}   add to a workspace (idempotent) → 200 | 404
    DELETE /papers/{id}/workspaces/{workspace_id}   remove from it (idempotent) → 200 | 404
    GET  /papers/{id}/file        the PDF itself → 200 application/pdf | 206 (Range) | 404 | 503
    POST /papers/{id}/extraction  (re-)run text extraction → 202 | 404 | 409 (already running)
    GET  /papers/{id}/text        extracted text, page by page → 200 | 404 | 409 (not completed)
    GET  /papers/{id}/chunks      passages for retrieval, with pages and offsets → 200 | 404 | 409
    POST /papers/{id}/embeddings  (re-)generate missing chunk embeddings → 202 | 404 | 409
    POST /papers/{id}/questions   answer a question from this paper's passages (RAG)
                                  → 200 | 404 | 409 (not ready) | 422 | 429 | 502 | 503

Text extraction runs as a background task: the upload (or retry) responds first,
with processing_status "uploaded"; the task then claims the file and moves it to
"processing", then "completed" or "failed"; on completion the text is also chunked
(services/chunking.py). A second background task then embeds the chunks
(services/paper_embedding.py; `embedding_status` pending → processing → completed |
failed). Clients poll GET /papers/{id}.

How multipart/form-data reaches the route: the browser sends one body split into
"parts" by a boundary string; each part has its own headers (name, filename,
Content-Type). Starlette (with python-multipart) parses it, spooling the file part to
a temporary file (in memory up to 1 MiB, then on disk), and FastAPI hands the route
an `UploadFile` (filename, content_type, file). Plain form fields arrive as strings
and are validated like query parameters.

Limits applied *before* parsing, so an oversized or abusive request is cut off early:
    max_body_size  the whole body (file + multipart overhead); FastAPI answers 413
    form_limits    at most one file, two text fields, each text field ≤ 4 KiB
The service then enforces the exact per-file limit (MAX_UPLOAD_BYTES) while copying.

Files are served only through GET /papers/{id}/file, after the same ownership check as
every other user-owned record. STORAGE_DIR itself is never mounted or exposed.
"""

import uuid
from dataclasses import asdict
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, File, Form, Query, Request, Response, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import StringConstraints

from app.api.deps import CurrentUser, DbSession, EmbedderDep, LLMDep, SessionScopeDep, SettingsDep, StorageDep
from app.core.config import get_settings
from app.schemas.common import ErrorResponse
from app.schemas.paper_qa import (
    AnswerBlock,
    AnswerClaim,
    AnswerResponse,
    AnswerSource,
    AttributionSummary,
    Grounding,
    QuestionRequest,
    Usage,
)
from app.schemas.papers import (
    ChunkRead,
    PageRead,
    PaperChunksRead,
    PaperList,
    PaperRead,
    PaperSort,
    PaperTextRead,
    PaperUpdate,
    ProcessingStatus,
    SearchText,
)
from app.services import citations, paper_embedding, paper_processing, paper_qa
from app.services import papers as paper_service

router = APIRouter(prefix="/papers", tags=["papers"])

# The request body may exceed the file by the multipart framing (boundaries, part
# headers) and the two small text fields: 64 KiB is far more than they need.
MULTIPART_OVERHEAD_BYTES = 64 * 1024
UPLOAD_BODY_LIMIT = get_settings().max_upload_bytes + MULTIPART_OVERHEAD_BYTES

PaperTitle = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]


def _error(description: str) -> dict:
    return {"model": ErrorResponse, "description": description}


NOT_FOUND = {status.HTTP_404_NOT_FOUND: _error("No such paper (or workspace) for this user")}
UPLOAD_ERRORS = {
    **NOT_FOUND,
    status.HTTP_409_CONFLICT: _error("The same PDF is already in this user's Library"),
    status.HTTP_413_CONTENT_TOO_LARGE: _error("File or request body over the size limit"),
    status.HTTP_415_UNSUPPORTED_MEDIA_TYPE: _error("Not a PDF (extension, declared type or content)"),
    status.HTTP_503_SERVICE_UNAVAILABLE: _error("The file could not be stored"),
}


@router.get("", response_model=PaperList, responses=NOT_FOUND)
def list_papers(
    db: DbSession,
    user: CurrentUser,
    workspace_id: Annotated[uuid.UUID | None, Query(description="Only papers linked to this workspace")] = None,
    status: Annotated[ProcessingStatus | None, Query(description="Only papers in this processing state")] = None,
    q: Annotated[SearchText | None, Query(description="Words to find in title, authors, abstract, venue, DOI, arXiv id")] = None,
    sort: Annotated[PaperSort, Query(description="newest, oldest, title (A–Z) or title_desc")] = "newest",
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PaperList:
    # An unknown status or sort, a malformed id or an over-long q is a 422 before this runs.
    items, total = paper_service.list_papers(
        db, user.id, workspace_id=workspace_id, status=status, query=q, sort=sort, limit=limit, offset=offset
    )
    return PaperList(items=[PaperRead.model_validate(p) for p in items], total=total, limit=limit, offset=offset)


@router.post(
    "/upload",
    status_code=status.HTTP_201_CREATED,
    response_model=PaperRead,
    responses=UPLOAD_ERRORS,
    max_body_size=UPLOAD_BODY_LIMIT,
    form_limits={"max_files": 1, "max_fields": 2, "max_part_size": 4096},
)
def upload_paper(
    file: Annotated[UploadFile, File(description="The PDF to add to the Library")],
    db: DbSession,
    user: CurrentUser,
    settings: SettingsDep,
    storage: StorageDep,
    session_scope: SessionScopeDep,
    embedder: EmbedderDep,
    background_tasks: BackgroundTasks,
    request: Request,
    response: Response,
    workspace_id: Annotated[uuid.UUID | None, Form(description="Also link the paper to this workspace")] = None,
    title: Annotated[PaperTitle | None, Form(description="Defaults to one derived from the filename")] = None,
) -> PaperRead:
    paper = paper_service.upload_pdf(
        db,
        storage,
        user.id,
        source=file.file,
        filename=file.filename,
        content_type=file.content_type,
        max_bytes=settings.max_upload_bytes,
        title=title or None,  # a blank title means "derive one"
        workspace_id=workspace_id,
    )
    response.headers["Location"] = str(request.url_for("get_paper", paper_id=str(paper.id)))
    # Runs after the response is sent, in the worker thread pool, with its own session.
    background_tasks.add_task(
        paper_processing.run_extraction, session_scope, storage, paper.file.id, paper_processing.chunking_config(settings)
    )
    # Tasks run one after the other: this one finds the chunks the extraction just made
    # (and does nothing if extraction failed: there's nothing pending to claim).
    background_tasks.add_task(paper_embedding.run_embedding, session_scope, embedder, paper.file.id)
    return PaperRead.model_validate(paper)


@router.get("/{paper_id}", response_model=PaperRead, responses=NOT_FOUND)
def get_paper(paper_id: uuid.UUID, db: DbSession, user: CurrentUser) -> PaperRead:
    return PaperRead.model_validate(paper_service.get_paper(db, user.id, paper_id))


@router.patch(
    "/{paper_id}",
    response_model=PaperRead,
    responses={**NOT_FOUND, status.HTTP_409_CONFLICT: _error("Another paper already has this DOI or arXiv ID")},
)
def update_paper(paper_id: uuid.UUID, body: PaperUpdate, db: DbSession, user: CurrentUser) -> PaperRead:
    # exclude_unset: only the fields the client actually sent (PATCH), nulls included.
    changes = body.model_dump(exclude_unset=True)
    return PaperRead.model_validate(paper_service.update_paper(db, user.id, paper_id, changes))


@router.delete("/{paper_id}", status_code=status.HTTP_204_NO_CONTENT, responses=NOT_FOUND)
def delete_paper(paper_id: uuid.UUID, db: DbSession, user: CurrentUser, storage: StorageDep) -> None:
    paper_service.delete_paper(db, storage, user.id, paper_id)


@router.put("/{paper_id}/workspaces/{workspace_id}", response_model=PaperRead, responses=NOT_FOUND)
def add_to_workspace(paper_id: uuid.UUID, workspace_id: uuid.UUID, db: DbSession, user: CurrentUser) -> PaperRead:
    return PaperRead.model_validate(paper_service.link_workspace(db, user.id, paper_id, workspace_id))


@router.delete("/{paper_id}/workspaces/{workspace_id}", response_model=PaperRead, responses=NOT_FOUND)
def remove_from_workspace(paper_id: uuid.UUID, workspace_id: uuid.UUID, db: DbSession, user: CurrentUser) -> PaperRead:
    return PaperRead.model_validate(paper_service.unlink_workspace(db, user.id, paper_id, workspace_id))


@router.get(
    "/{paper_id}/file",
    response_class=FileResponse,
    responses={
        status.HTTP_200_OK: {"content": {"application/pdf": {}}, "description": "The PDF"},
        **NOT_FOUND,
        status.HTTP_503_SERVICE_UNAVAILABLE: _error("The stored file is missing or unreadable"),
    },
)
def get_paper_file(paper_id: uuid.UUID, db: DbSession, user: CurrentUser, storage: StorageDep) -> FileResponse:
    paper_file, path = paper_service.get_paper_file(db, storage, user.id, paper_id)
    # FileResponse streams from disk in chunks and supports Range requests (206), which
    # a PDF viewer uses to fetch the pages it needs without downloading everything.
    return FileResponse(
        path,
        media_type=paper_file.content_type,  # always application/pdf: we verified it
        # inline: a browser may display it. The name is encoded by Starlette (RFC 6266 /
        # 5987), so quotes or non-ASCII in it can't break out of the header.
        filename=paper_file.original_filename,
        content_disposition_type="inline",
        headers={
            # Never let a browser "sniff" the bytes and decide it's HTML or script.
            "X-Content-Type-Options": "nosniff",
            # A user's private document: browsers may cache it, shared caches may not.
            "Cache-Control": "private, no-cache",
        },
    )


@router.post(
    "/{paper_id}/extraction",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=PaperRead,
    responses={**NOT_FOUND, status.HTTP_409_CONFLICT: _error("Extraction is already running")},
)
def retry_extraction(
    paper_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
    settings: SettingsDep,
    storage: StorageDep,
    session_scope: SessionScopeDep,
    embedder: EmbedderDep,
    background_tasks: BackgroundTasks,
) -> PaperRead:
    """Run text extraction again (after a failure, or to pick up a newer extractor).

    202 Accepted: the work is queued, not done. Safe to call twice: pages are replaced,
    never duplicated, and a second concurrent run gives up at its claim.
    """
    paper = paper_processing.request_extraction(db, user.id, paper_id)
    background_tasks.add_task(
        paper_processing.run_extraction, session_scope, storage, paper.file.id, paper_processing.chunking_config(settings)
    )
    # Tasks run one after the other: this one finds the chunks the extraction just made
    # (and does nothing if extraction failed: there's nothing pending to claim).
    background_tasks.add_task(paper_embedding.run_embedding, session_scope, embedder, paper.file.id)
    return PaperRead.model_validate(paper)


@router.get(
    "/{paper_id}/text",
    response_model=PaperTextRead,
    responses={**NOT_FOUND, status.HTTP_409_CONFLICT: _error("Extraction hasn't completed")},
)
def get_paper_text(paper_id: uuid.UUID, db: DbSession, user: CurrentUser) -> PaperTextRead:
    paper_file, pages = paper_processing.get_paper_text(db, user.id, paper_id)
    return PaperTextRead(
        paper_id=paper_id,
        page_count=len(pages),
        char_count=sum(len(page.text) for page in pages),
        pages=[PageRead.model_validate(page) for page in pages],
    )


@router.get(
    "/{paper_id}/chunks",
    response_model=PaperChunksRead,
    responses={**NOT_FOUND, status.HTTP_409_CONFLICT: _error("Extraction hasn't completed")},
)
def get_paper_chunks(
    paper_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
    limit: Annotated[int, Query(ge=1, le=500)] = 200,
    offset: Annotated[int, Query(ge=0)] = 0,
    include_embeddings: Annotated[bool, Query(description="Also return each chunk's vector (384 numbers)")] = False,
) -> PaperChunksRead:
    """The paper's text split into passages for retrieval, in reading order."""
    paper_file, chunks, total, embedded = paper_processing.get_paper_chunks(
        db, user.id, paper_id, limit=limit, offset=offset, with_embeddings=include_embeddings
    )
    return PaperChunksRead(
        paper_id=paper_id,
        chunking=paper_file.chunking,
        total=total,
        embedded_count=embedded,
        limit=limit,
        offset=offset,
        chunks=[
            ChunkRead(
                chunk_index=c.chunk_index,
                text=c.text,
                token_count=c.token_count,
                start_page=c.start_page,
                start_offset=c.start_offset,
                end_page=c.end_page,
                end_offset=c.end_offset,
                section=c.section,
                embedded=has_vector,
                embedding=[float(x) for x in c.embedding] if include_embeddings and has_vector else None,
            )
            for c, has_vector in chunks
        ],
    )


@router.post(
    "/{paper_id}/embeddings",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=PaperRead,
    responses={**NOT_FOUND, status.HTTP_409_CONFLICT: _error("No chunks yet, or embedding is already running")},
)
def request_embeddings(
    paper_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
    session_scope: SessionScopeDep,
    embedder: EmbedderDep,
    background_tasks: BackgroundTasks,
) -> PaperRead:
    """Generate the chunks' missing embeddings (after a failure, or for an older model).

    202 Accepted: queued, not done. Safe to repeat: chunks that already have a vector
    from the current model are never embedded again.
    """
    paper = paper_embedding.request_embedding(db, user.id, paper_id, embedder.model_id)
    background_tasks.add_task(paper_embedding.run_embedding, session_scope, embedder, paper.file.id)
    return PaperRead.model_validate(paper)


# What `grounding.checked` reports: only what was actually checked (services/citations.py).
CHECKED_WITH_MODEL = ["citations_refer_to_supplied_passages", "cited_numbers_and_quotes_appear_in_cited_passages"]
CHECKED_WITHOUT_MODEL: list[str] = []  # no model answer, nothing to check


@router.post(
    "/{paper_id}/questions",
    response_model=AnswerResponse,
    responses={
        **NOT_FOUND,
        status.HTTP_409_CONFLICT: _error("The paper isn't ready for questions (still processing, failed, no text)"),
        status.HTTP_429_TOO_MANY_REQUESTS: _error("The language model's rate limit or daily quota (see Retry-After)"),
        status.HTTP_502_BAD_GATEWAY: _error("The language model's response couldn't be used"),
        status.HTTP_503_SERVICE_UNAVAILABLE: _error("A model is unavailable or not configured"),
    },
)
def ask_question(
    paper_id: uuid.UUID,
    body: QuestionRequest,
    db: DbSession,
    user: CurrentUser,
    settings: SettingsDep,
    embedder: EmbedderDep,
    llm: LLMDep,
) -> AnswerResponse:
    """Answer a question using only this paper's passages, with the passages as sources.

    One language-model request per question (none when nothing relevant is found).
    Nothing is stored. Read `grounding` and `notes` before trusting an answer: citations
    are checked to point at real passages, but claims are not verified.
    """
    result = paper_qa.answer_question(
        db,
        embedder,
        llm,
        user.id,
        paper_id,
        body.question,
        top_k=body.top_k or settings.qa_top_k,
        min_similarity=settings.qa_min_similarity,
        max_context_chars=settings.qa_max_context_chars,
    )
    attribution = result.attribution or citations.attribute(result.answer, [])
    return AnswerResponse(
        paper_id=paper_id,
        question=result.question,
        answer=result.answer,
        status=result.status,
        sources=[
            AnswerSource(
                number=source.number,
                cited=source.cited,
                paper_id=source.hit.paper_id,
                paper_title=source.hit.paper_title,
                page_label=citations.page_label(source.hit.start_page, source.hit.end_page),
                kind=source.kind,
                similarity=source.similarity,
                chunk_index=source.hit.chunk_index,
                text=source.hit.text,
                section=source.hit.section,
                start_page=source.hit.start_page,
                start_offset=source.hit.start_offset,
                end_page=source.hit.end_page,
                end_offset=source.hit.end_offset,
            )
            for source in result.sources
        ],
        grounding=Grounding(
            checked=CHECKED_WITH_MODEL if result.model else CHECKED_WITHOUT_MODEL,
            cited_numbers=result.grounding.cited_numbers,
            invalid_citations=result.grounding.invalid_citations,
            uncited=result.grounding.uncited,
            says_insufficient=result.grounding.says_insufficient,
        ),
        model=result.model,
        truncated=result.truncated,
        passages_retrieved=result.passages_retrieved,
        passages_omitted=result.passages_omitted,
        below_threshold=result.below_threshold,
        notes=result.notes,
        blocks=[
            AnswerBlock(
                type=block.type,
                depth=block.depth,
                number=block.number,
                claims=[AnswerClaim(**asdict(claim)) for claim in block.claims],
            )
            for block in attribution.blocks
        ],
        attribution=AttributionSummary(**asdict(attribution.summary)),
        usage=Usage(input_tokens=result.input_tokens, output_tokens=result.output_tokens, latency_ms=result.latency_ms),
    )
