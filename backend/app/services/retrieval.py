"""Semantic retrieval: find the chunks whose meaning is closest to a question.

    search_chunks   query text → the top-k most similar chunks in the user's papers

How it works:
  1. Decide the scope: the papers named (paper_ids), the papers in a workspace, both
     (their intersection), or the whole Library. Ids that aren't the user's are a 404.
  2. Split the scope into papers that can be searched (embedding completed, with the
     current model) and papers that can't (not extracted, still embedding, failed,
     another model). The second group is reported, never silently ignored: "no
     results" must not be confused with "nothing was searched".
  3. Embed the question once, with the same model as the chunks (embed_query adds
     bge's query instruction). Stored chunk vectors are only read, never recomputed.
  4. One SQL query ranks the scope's chunks by pgvector's cosine distance `<=>` to
     the question vector, and returns the k closest. Postgres computes the distance;
     the score we return is exactly 1 − that distance.

The score is cosine similarity: the cosine of the angle between the two unit
vectors, their dot product. 1 means the same direction (same meaning, to the model),
0 unrelated, negative opposite. For bge-small-en-v1.5 the scale is compressed:
almost every English text pair scores above ~0.3, related passages ~0.6–0.8. So a
score is only meaningful *relative to this model*, and `min_similarity` was
calibrated on real papers (docs/ARCHITECTURE.md §6.10). Top-k matches below it are
dropped and counted (`below_threshold`), so a client can say "nothing relevant
found" rather than present a weak match as an answer.

Exact search, no vector index: Postgres compares the query with every chunk in
scope (a sequential scan over at most a few thousand rows per user, milliseconds).
An approximate index (HNSW) only pays off at hundreds of thousands of vectors, and
it would apply the paper filters *after* finding neighbours, which can return fewer
than k results. Revisit when a Library is large enough to measure a need.
"""

import uuid
from dataclasses import dataclass, field
from typing import Literal

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models import Paper, PaperChunk, PaperFile, workspace_papers
from app.services.embeddings import Embedder, EmbeddingError
from app.services.errors import ModelUnavailableError, NotFoundError
from app.services.workspaces import get_workspace

# Why a paper in scope wasn't searched.
UnsearchableReason = Literal[
    "no_file",  # no PDF attached
    "not_extracted",  # text extraction hasn't completed (or failed)
    "no_text",  # extracted, but no chunks (no text to search)
    "embedding_pending",  # queued or running: searchable soon
    "embedding_failed",  # needs a retry (POST /papers/{id}/embeddings)
    "outdated_model",  # embedded with another model: vectors not comparable
]


@dataclass(frozen=True)
class SearchHit:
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
    similarity: float  # cosine similarity, 1 − pgvector's cosine distance


@dataclass(frozen=True)
class UnsearchablePaper:
    paper_id: uuid.UUID
    title: str
    reason: UnsearchableReason


@dataclass
class SearchResult:
    hits: list[SearchHit]  # best first, all ≥ min_similarity
    below_threshold: int  # top-k matches dropped for scoring under min_similarity
    searched_papers: int
    searched_chunks: int
    unsearchable: list[UnsearchablePaper] = field(default_factory=list)


def search_chunks(
    db: Session,
    embedder: Embedder,
    owner_id: uuid.UUID,
    query: str,
    *,
    top_k: int,
    min_similarity: float,
    paper_ids: list[uuid.UUID] | None = None,
    workspace_id: uuid.UUID | None = None,
    exclude_sections: str | None = None,
) -> SearchResult:
    """Rank the scope's chunks by similarity to `query` and return the best `top_k`.

    `exclude_sections`: a case-insensitive regular expression; chunks whose section
    heading matches it are skipped (paper Q&A uses it for reference lists, which match
    almost any question on cited titles). Chunks with no section are kept.

    Raises NotFoundError (a paper or the workspace isn't the user's) or
    ModelUnavailableError (the query couldn't be embedded).
    """
    searchable, unsearchable = _scope(db, embedder.model_id, owner_id, paper_ids, workspace_id)
    if not searchable:  # nothing to compare with: don't run the model at all
        return SearchResult(hits=[], below_threshold=0, searched_papers=0, searched_chunks=0, unsearchable=unsearchable)

    try:
        query_vector = embedder.embed_query(query)
    except EmbeddingError as error:
        raise ModelUnavailableError(error.message) from error

    file_ids = list(searchable)
    distance = PaperChunk.embedding.cosine_distance(query_vector)  # `embedding <=> :vector`, a bound parameter
    rows = db.execute(
        select(PaperChunk, PaperFile.paper_id, distance.label("distance"))
        .join(PaperFile, PaperFile.id == PaperChunk.paper_file_id)
        .where(
            PaperChunk.paper_file_id.in_(file_ids),
            PaperChunk.embedding.is_not(None),
            # Checked again here, not only in _scope: if the paper was re-chunked a
            # moment ago, its (new) chunks aren't embedded with this model yet.
            PaperFile.owner_id == owner_id,
            PaperFile.embedding_status == "completed",
            PaperFile.embedding_model == embedder.model_id,
            *_section_filter(exclude_sections),
        )
        # Ties (identical vectors) in a stable order: the same query gives the same list.
        .order_by(distance, PaperChunk.paper_file_id, PaperChunk.chunk_index)
        .limit(top_k)
    ).all()

    titles = {file_id: title for file_id, (_, title) in searchable.items()}
    hits: list[SearchHit] = []
    below = 0
    for chunk, paper_id, chunk_distance in rows:
        similarity = 1.0 - float(chunk_distance)
        if similarity < min_similarity:
            below += 1  # rows come best first, so every later one is below too
            continue
        hits.append(
            SearchHit(
                paper_id=paper_id,
                paper_title=titles[chunk.paper_file_id],
                chunk_index=chunk.chunk_index,
                text=chunk.text,
                section=chunk.section,
                start_page=chunk.start_page,
                start_offset=chunk.start_offset,
                end_page=chunk.end_page,
                end_offset=chunk.end_offset,
                token_count=chunk.token_count,
                similarity=similarity,
            )
        )

    searched_chunks = db.scalar(
        select(func.count())
        .select_from(PaperChunk)
        .where(PaperChunk.paper_file_id.in_(file_ids), PaperChunk.embedding.is_not(None), *_section_filter(exclude_sections))
    )
    return SearchResult(
        hits=hits,
        below_threshold=below,
        searched_papers=len(searchable),
        searched_chunks=searched_chunks or 0,
        unsearchable=unsearchable,
    )


def _section_filter(pattern: str | None) -> list:
    if pattern is None:
        return []
    # `!~*` is PostgreSQL's case-insensitive "doesn't match"; the pattern is a bound parameter.
    return [or_(PaperChunk.section.is_(None), PaperChunk.section.op("!~*")(pattern))]


def _scope(
    db: Session,
    model_id: str,
    owner_id: uuid.UUID,
    paper_ids: list[uuid.UUID] | None,
    workspace_id: uuid.UUID | None,
) -> tuple[dict[uuid.UUID, tuple[uuid.UUID, str]], list[UnsearchablePaper]]:
    """The papers to search: {paper_file_id: (paper_id, title)}, and those that can't be."""
    stmt = (
        select(Paper.id, Paper.title, PaperFile)
        .outerjoin(PaperFile, PaperFile.paper_id == Paper.id)
        .where(Paper.owner_id == owner_id)
        .order_by(Paper.title, Paper.id)
    )
    if workspace_id is not None:
        get_workspace(db, owner_id, workspace_id)  # NotFoundError if it isn't the user's
        stmt = stmt.where(
            Paper.id.in_(select(workspace_papers.c.paper_id).where(workspace_papers.c.workspace_id == workspace_id))
        )
    if paper_ids is not None:
        stmt = stmt.where(Paper.id.in_(paper_ids))
    rows = db.execute(stmt).all()

    if paper_ids is not None:
        # Every named paper must be the user's. (With a workspace too, a paper of the
        # user's that isn't in it is simply out of scope, like any filter.)
        owned = set(db.scalars(select(Paper.id).where(Paper.owner_id == owner_id, Paper.id.in_(paper_ids))))
        if owned != set(paper_ids):
            raise NotFoundError("Paper not found")

    searchable: dict[uuid.UUID, tuple[uuid.UUID, str]] = {}
    unsearchable: list[UnsearchablePaper] = []
    for paper_id, title, paper_file in rows:
        reason = _unsearchable_reason(paper_file, model_id)
        if reason is None:
            searchable[paper_file.id] = (paper_id, title)
        else:
            unsearchable.append(UnsearchablePaper(paper_id=paper_id, title=title, reason=reason))
    return searchable, unsearchable


def _unsearchable_reason(paper_file: PaperFile | None, model_id: str) -> UnsearchableReason | None:
    if paper_file is None:
        return "no_file"
    if paper_file.processing_status != "completed":
        return "not_extracted"
    match paper_file.embedding_status:
        case None:
            return "no_text"
        case "pending" | "processing":
            return "embedding_pending"
        case "failed":
            return "embedding_failed"
    if paper_file.embedding_model != model_id:
        return "outdated_model"
    return None
