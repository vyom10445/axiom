"""Semantic search routes under /api/v1/search.

    POST /search   chunks most similar in meaning to a question → 200 | 404 | 422 | 503

POST, not GET, although nothing is written: the request is a structured body (a
question of up to 1000 characters, a list of up to 100 paper ids), which doesn't fit
comfortably or privately in a URL (URLs end up in logs and browser history).

Retrieval only: the response is passages from the user's papers with their scores
and locations. Generating an answer from them is a later session.
"""

from fastapi import APIRouter, status

from app.api.deps import CurrentUser, DbSession, EmbedderDep, SettingsDep
from app.schemas.common import ErrorResponse
from app.schemas.search import SearchHitRead, SearchRequest, SearchResponse, UnsearchablePaperRead
from app.services import paper_qa, retrieval

router = APIRouter(prefix="/search", tags=["search"])


@router.post(
    "",
    response_model=SearchResponse,
    responses={
        status.HTTP_404_NOT_FOUND: {"model": ErrorResponse, "description": "A paper or the workspace isn't this user's"},
        status.HTTP_503_SERVICE_UNAVAILABLE: {"model": ErrorResponse, "description": "The embedding model is unavailable"},
    },
)
def search(body: SearchRequest, db: DbSession, user: CurrentUser, settings: SettingsDep, embedder: EmbedderDep) -> SearchResponse:
    """Find the passages in the user's papers closest in meaning to the query.

    Reference lists and acknowledgments are left out: their titles match almost any
    question without saying anything about it (ARCHITECTURE §6.12).
    """
    min_similarity = body.min_similarity if body.min_similarity is not None else settings.search_min_similarity
    result = retrieval.search_chunks(
        db,
        embedder,
        user.id,
        body.query,
        top_k=body.top_k,
        min_similarity=min_similarity,
        paper_ids=body.paper_ids,
        workspace_id=body.workspace_id,
        exclude_sections=paper_qa.EXCLUDED_SECTIONS,
    )
    return SearchResponse(
        query=body.query,
        model=embedder.model_id,
        top_k=body.top_k,
        min_similarity=min_similarity,
        results=[
            SearchHitRead(rank=rank, **hit.__dict__) for rank, hit in enumerate(result.hits, start=1)
        ],
        below_threshold=result.below_threshold,
        searched_paper_count=result.searched_papers,
        searched_chunk_count=result.searched_chunks,
        unsearchable=[UnsearchablePaperRead.model_validate(p) for p in result.unsearchable],
    )
