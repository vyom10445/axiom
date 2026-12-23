"""retrieval: ranking by cosine similarity, scope (papers, workspace), thresholds,
papers that can't be searched, ownership.

FakeEmbedder's vectors are hashes, not meaning, but they make the right answer
knowable: a query equal to a chunk's text gets exactly that chunk's vector, so it
must come first with similarity 1. Meaning is checked with the real model by hand
(docs/ARCHITECTURE.md §6.10) and in tests/services/test_embeddings.py (opt-in).
"""

import io
import math
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session, undefer

from app.models import Paper, PaperChunk, PaperFile
from app.services import paper_embedding, paper_processing, retrieval
from app.services import papers as paper_service
from app.services import users as user_service
from app.services import workspaces as workspace_service
from app.services.chunking import ChunkingConfig
from app.services.errors import ModelUnavailableError, NotFoundError
from app.storage import LocalFileStorage
from tests.fakes import FakeEmbedder, fake_vector, make_research_pdf, make_scanned_pdf

SMALL_CHUNKS = ChunkingConfig(chunk_size=40, overlap=8, min_tokens=5)
ANY = -1.0  # min_similarity that keeps every match


@pytest.fixture
def storage(tmp_path: Path) -> LocalFileStorage:
    return LocalFileStorage(tmp_path / "storage")


@pytest.fixture
def scope(db_session: Session):
    @contextmanager
    def session_scope() -> Iterator[Session]:
        yield db_session

    return session_scope


@pytest.fixture
def owner_id(db_session: Session) -> uuid.UUID:
    return user_service.ensure_user(db_session, "ada@example.org", "ada").id


@pytest.fixture
def embedder() -> FakeEmbedder:
    return FakeEmbedder()


@pytest.fixture
def add_paper(db_session: Session, scope, storage, owner_id, embedder):
    """Upload, extract, chunk and (by default) embed a paper with its own title."""

    def _add(title: str, *, embed: bool = True, data: bytes | None = None, owner: uuid.UUID | None = None) -> Paper:
        paper = paper_service.upload_pdf(
            db_session,
            storage,
            owner or owner_id,
            source=io.BytesIO(data if data is not None else make_research_pdf(title=title, body_pages=2)),
            filename=f"{title}.pdf",
            content_type="application/pdf",
            max_bytes=10 * 1024 * 1024,
        )
        paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS)
        if embed:
            assert paper_embedding.run_embedding(scope, embedder, paper.file.id) == "completed"
        db_session.expire_all()
        return db_session.get(Paper, paper.id)

    return _add


def chunks_of(db: Session, paper: Paper) -> list[PaperChunk]:
    return list(
        db.scalars(
            select(PaperChunk)
            .where(PaperChunk.paper_file_id == paper.file.id)
            .order_by(PaperChunk.chunk_index)
            .options(undefer(PaperChunk.embedding))
        )
    )


def search(db: Session, embedder: FakeEmbedder, owner_id: uuid.UUID, query: str, **kwargs) -> retrieval.SearchResult:
    kwargs.setdefault("top_k", 5)
    kwargs.setdefault("min_similarity", ANY)
    return retrieval.search_chunks(db, embedder, owner_id, query, **kwargs)


# --- ranking -------------------------------------------------------------------------------


@pytest.mark.db
def test_the_chunk_matching_the_query_ranks_first_with_its_location(db_session, embedder, owner_id, add_paper) -> None:
    paper = add_paper("Attention Is All You Need")
    target = chunks_of(db_session, paper)[2]

    result = search(db_session, embedder, owner_id, target.text)

    best = result.hits[0]
    assert (best.paper_id, best.chunk_index) == (paper.id, target.chunk_index)
    assert math.isclose(best.similarity, 1.0, abs_tol=1e-5)  # same vector: cosine 1
    assert best.paper_title == "Attention Is All You Need" and best.text == target.text
    assert (best.start_page, best.start_offset, best.end_page, best.end_offset) == (
        target.start_page, target.start_offset, target.end_page, target.end_offset,
    )  # fmt: skip
    assert best.section == target.section and best.token_count == target.token_count
    similarities = [hit.similarity for hit in result.hits]
    assert similarities == sorted(similarities, reverse=True)


@pytest.mark.db
def test_scores_are_the_real_cosine_similarity(db_session, embedder, owner_id, add_paper) -> None:
    paper = add_paper("A Paper")
    query = "how are passages ranked?"
    query_vector = fake_vector(query)

    result = search(db_session, embedder, owner_id, query, top_k=50)

    stored = {c.chunk_index: [float(x) for x in c.embedding] for c in chunks_of(db_session, paper)}
    assert len(result.hits) == len(stored) == result.searched_chunks
    for hit in result.hits:  # 1 − pgvector's cosine distance == the dot product of unit vectors
        dot = sum(a * b for a, b in zip(query_vector, stored[hit.chunk_index], strict=True))
        assert math.isclose(hit.similarity, dot, abs_tol=1e-5)


@pytest.mark.db
def test_a_query_embeds_only_the_query_never_the_chunks(db_session, embedder, owner_id, add_paper) -> None:
    add_paper("A Paper")
    chunk_calls = len(embedder.calls)

    search(db_session, embedder, owner_id, "first question")
    search(db_session, embedder, owner_id, "second question")

    assert len(embedder.calls) == chunk_calls  # stored vectors are reused
    assert embedder.queries == ["first question", "second question"]


@pytest.mark.db
def test_top_k_limits_the_results(db_session, embedder, owner_id, add_paper) -> None:
    add_paper("A Paper")
    assert len(search(db_session, embedder, owner_id, "q", top_k=2).hits) == 2


@pytest.mark.db
def test_matches_below_min_similarity_are_dropped_and_counted(db_session, embedder, owner_id, add_paper) -> None:
    paper = add_paper("A Paper")
    target = chunks_of(db_session, paper)[0]

    # Hash vectors of different texts are nearly orthogonal (cosine ≈ 0): only the exact match passes 0.9.
    result = search(db_session, embedder, owner_id, target.text, top_k=4, min_similarity=0.9)

    assert [hit.chunk_index for hit in result.hits] == [target.chunk_index]
    assert result.below_threshold == 3

    nothing = search(db_session, embedder, owner_id, "unrelated question", top_k=4, min_similarity=0.9)
    assert nothing.hits == [] and nothing.below_threshold == 4 and nothing.searched_papers == 1


# --- scope ---------------------------------------------------------------------------------


@pytest.mark.db
def test_search_within_selected_papers(db_session, embedder, owner_id, add_paper) -> None:
    first, second, third = add_paper("First"), add_paper("Second"), add_paper("Third")
    in_third = chunks_of(db_session, third)[0].text

    only_first = search(db_session, embedder, owner_id, in_third, paper_ids=[first.id], top_k=50)
    assert {hit.paper_id for hit in only_first.hits} == {first.id} and only_first.searched_papers == 1

    two = search(db_session, embedder, owner_id, in_third, paper_ids=[second.id, third.id], top_k=50)
    assert {hit.paper_id for hit in two.hits} == {second.id, third.id}
    assert two.hits[0].paper_id == third.id  # the exact match, found across papers

    everything = search(db_session, embedder, owner_id, in_third, top_k=50)
    assert {hit.paper_id for hit in everything.hits} == {first.id, second.id, third.id}


@pytest.mark.db
def test_search_within_a_workspace_and_its_intersection_with_papers(db_session, embedder, owner_id, add_paper) -> None:
    first, second, outside = add_paper("First"), add_paper("Second"), add_paper("Outside")
    workspace = workspace_service.create_workspace(db_session, owner_id, name="Thesis", description=None)
    for paper in (first, second):
        paper_service.link_workspace(db_session, owner_id, paper.id, workspace.id)

    in_workspace = search(db_session, embedder, owner_id, "q", workspace_id=workspace.id, top_k=50)
    assert {hit.paper_id for hit in in_workspace.hits} == {first.id, second.id}

    both = search(db_session, embedder, owner_id, "q", workspace_id=workspace.id, paper_ids=[second.id, outside.id], top_k=50)
    assert {hit.paper_id for hit in both.hits} == {second.id} and both.searched_papers == 1


@pytest.mark.db
def test_unknown_or_foreign_papers_and_workspaces_are_not_found(db_session, embedder, owner_id, add_paper) -> None:
    other = user_service.ensure_user(db_session, "alan@example.org", "alan").id
    theirs = add_paper("Theirs", owner=other)
    theirs_workspace = workspace_service.create_workspace(db_session, other, name="Theirs", description=None)
    mine = add_paper("Mine")

    for kwargs in (
        {"paper_ids": [theirs.id]},
        {"paper_ids": [mine.id, uuid.uuid7()]},
        {"workspace_id": theirs_workspace.id},
        {"workspace_id": uuid.uuid7()},
    ):
        with pytest.raises(NotFoundError):
            search(db_session, embedder, owner_id, "q", **kwargs)


@pytest.mark.db
def test_the_library_search_never_returns_another_users_chunks(db_session, embedder, owner_id, add_paper) -> None:
    other = user_service.ensure_user(db_session, "alan@example.org", "alan").id
    theirs = add_paper("Theirs", owner=other)
    mine = add_paper("Mine")

    result = search(db_session, embedder, owner_id, chunks_of(db_session, theirs)[0].text, top_k=50)

    assert {hit.paper_id for hit in result.hits} == {mine.id} and result.searched_papers == 1


# --- papers that can't be searched -----------------------------------------------------------


@pytest.mark.db
def test_papers_that_cannot_be_searched_are_reported_with_a_reason(
    db_session, scope, embedder, owner_id, add_paper
) -> None:
    ready = add_paper("Ready")
    pending = add_paper("Pending", embed=False)
    scanned = add_paper("Scanned", embed=False, data=make_scanned_pdf())
    failed = add_paper("Failed", embed=False)
    assert paper_embedding.run_embedding(scope, FakeEmbedder(fail_after=0), failed.file.id) == "failed"
    outdated = add_paper("Outdated")
    db_session.get(PaperFile, outdated.file.id).embedding_model = "another-model@0"
    no_file = Paper(owner_id=owner_id, title="No file")
    db_session.add(no_file)
    db_session.flush()

    result = search(db_session, embedder, owner_id, "q", top_k=50)

    assert {(p.paper_id, p.reason) for p in result.unsearchable} == {
        (pending.id, "embedding_pending"),
        (scanned.id, "not_extracted"),
        (failed.id, "embedding_failed"),
        (outdated.id, "outdated_model"),  # its vectors are in another model's space
        (no_file.id, "no_file"),
    }
    assert {hit.paper_id for hit in result.hits} == {ready.id} and result.searched_papers == 1


@pytest.mark.db
def test_with_nothing_searchable_the_model_is_not_run(db_session, embedder, owner_id, add_paper) -> None:
    pending = add_paper("Pending", embed=False)

    result = search(db_session, embedder, owner_id, "q", paper_ids=[pending.id])

    assert result.hits == [] and result.searched_papers == result.searched_chunks == 0
    assert [p.reason for p in result.unsearchable] == ["embedding_pending"]
    assert embedder.queries == []


@pytest.mark.db
def test_an_unavailable_model_is_reported(db_session, embedder, owner_id, add_paper) -> None:
    add_paper("A Paper")
    embedder.fail_after = 0

    with pytest.raises(ModelUnavailableError):
        search(db_session, embedder, owner_id, "q")
