"""paper_embedding: lifecycle, storage in pgvector, no duplicate work, failures, retries.

Uses FakeEmbedder (deterministic, offline). The real model is checked in
tests/services/test_embeddings.py (opt-in) and by hand on real papers.
"""

import io
import math
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session, undefer

from app.models import Paper, PaperChunk, PaperFile
from app.models.paper_chunk import EMBEDDING_DIMENSION
from app.services import paper_embedding, paper_processing
from app.services import papers as paper_service
from app.services import users as user_service
from app.services.chunking import ChunkingConfig
from app.services.errors import ConflictError, NotFoundError
from app.storage import LocalFileStorage
from tests.fakes import FakeEmbedder, fake_vector, make_research_pdf, make_scanned_pdf

SMALL_CHUNKS = ChunkingConfig(chunk_size=40, overlap=8, min_tokens=5)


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
def extracted(db_session: Session, scope, storage, owner_id):
    """Upload + extract (+ chunk) a paper; embedding not run yet."""

    def _extracted(data: bytes | None = None) -> Paper:
        paper = paper_service.upload_pdf(
            db_session,
            storage,
            owner_id,
            source=io.BytesIO(make_research_pdf(body_pages=3) if data is None else data),
            filename="paper.pdf",
            content_type="application/pdf",
            max_bytes=10 * 1024 * 1024,
        )
        paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS)
        return paper

    return _extracted


def file_of(db: Session, paper: Paper) -> PaperFile:
    db.expire_all()
    return db.get(PaperFile, paper.file.id)


def chunks_of(db: Session, paper: Paper) -> list[PaperChunk]:
    db.expire_all()
    return list(
        db.scalars(
            select(PaperChunk)
            .where(PaperChunk.paper_file_id == paper.file.id)
            .order_by(PaperChunk.chunk_index)
            .options(undefer(PaperChunk.embedding))
        ).all()
    )


# --- the happy path ---------------------------------------------------------------------------


@pytest.mark.db
def test_new_chunks_are_pending_then_embedded_and_stored_as_vectors(db_session: Session, scope, extracted) -> None:
    paper = extracted()
    assert file_of(db_session, paper).embedding_status == "pending"
    embedder = FakeEmbedder()

    assert paper_embedding.run_embedding(scope, embedder, paper.file.id) == "completed"

    paper_file = file_of(db_session, paper)
    assert paper_file.embedding_status == "completed" and paper_file.embedding_model == embedder.model_id
    assert paper_file.embedded_at is not None and paper_file.embedding_attempts == 1
    chunks = chunks_of(db_session, paper)
    assert len(chunks) >= 3
    for chunk in chunks:
        stored = [float(x) for x in chunk.embedding]  # read back from pgvector
        assert len(stored) == EMBEDDING_DIMENSION
        assert math.isclose(math.sqrt(sum(x * x for x in stored)), 1.0, abs_tol=1e-5)
        expected = fake_vector(chunk.text)
        assert max(abs(a - b) for a, b in zip(stored, expected, strict=True)) < 1e-6  # float4 precision
    assert paper_embedding.embedding_counts(db_session, paper.file.id) == (len(chunks), len(chunks))


@pytest.mark.db
def test_pgvector_cosine_distance_matches_the_dot_product(db_session: Session, scope, extracted) -> None:
    paper = extracted()
    paper_embedding.run_embedding(scope, FakeEmbedder(), paper.file.id)
    first, second = chunks_of(db_session, paper)[:2]

    distance, self_distance = db_session.execute(
        text(
            "SELECT a.embedding <=> b.embedding, a.embedding <=> a.embedding FROM paper_chunks a, paper_chunks b "
            "WHERE a.paper_file_id = :f AND b.paper_file_id = :f AND a.chunk_index = :i AND b.chunk_index = :j"
        ),
        {"f": paper.file.id, "i": first.chunk_index, "j": second.chunk_index},
    ).one()

    dot = sum(a * b for a, b in zip(first.embedding, second.embedding, strict=True))
    assert math.isclose(distance, 1 - dot, abs_tol=1e-5)  # cosine distance = 1 − cosine similarity
    assert math.isclose(self_distance, 0.0, abs_tol=1e-6)


@pytest.mark.db
def test_the_database_rejects_a_vector_of_the_wrong_size(db_session: Session, scope, extracted) -> None:
    paper = extracted()
    with pytest.raises(DBAPIError, match="expected 384 dimensions"):
        db_session.execute(
            text("UPDATE paper_chunks SET embedding = :v WHERE paper_file_id = :f"),
            {"v": "[" + ",".join(["0.1"] * 768) + "]", "f": paper.file.id},
        )
    db_session.rollback()


# --- no duplicate work ------------------------------------------------------------------------


@pytest.mark.db
def test_a_completed_file_is_not_embedded_again(db_session: Session, scope, extracted, owner_id) -> None:
    paper = extracted()
    embedder = FakeEmbedder()
    paper_embedding.run_embedding(scope, embedder, paper.file.id)
    calls = len(embedder.calls)

    assert paper_embedding.run_embedding(scope, embedder, paper.file.id) is None  # nothing to claim
    paper_embedding.request_embedding(db_session, owner_id, paper.id, embedder.model_id)  # a retry request
    assert paper_embedding.run_embedding(scope, embedder, paper.file.id) is None

    assert len(embedder.calls) == calls
    assert file_of(db_session, paper).embedding_attempts == 1
    assert paper_embedding.files_to_embed(db_session, embedder.model_id) == []


@pytest.mark.db
def test_a_failed_run_keeps_saved_batches_and_the_retry_embeds_only_the_rest(
    db_session: Session, scope, extracted, owner_id, monkeypatch
) -> None:
    monkeypatch.setattr(paper_embedding, "SAVE_EVERY", 2)
    paper = extracted()
    flaky = FakeEmbedder(fail_after=1)  # the first batch works, the second raises

    assert paper_embedding.run_embedding(scope, flaky, paper.file.id) == "failed"

    paper_file = file_of(db_session, paper)
    assert (paper_file.embedding_status, paper_file.embedding_error_code) == ("failed", "model_unavailable")
    assert "couldn't be loaded" in paper_file.embedding_error
    total = len(chunks_of(db_session, paper))
    assert paper_embedding.embedding_counts(db_session, paper.file.id) == (2, total)
    assert paper_embedding.files_to_embed(db_session, flaky.model_id) == [paper.file.id]

    paper_embedding.request_embedding(db_session, owner_id, paper.id, flaky.model_id)
    healthy = FakeEmbedder()
    assert paper_embedding.run_embedding(scope, healthy, paper.file.id) == "completed"

    first_batch = flaky.embedded_texts
    assert len(first_batch) == 2 and not set(first_batch) & set(healthy.embedded_texts)  # not embedded twice
    assert len(healthy.embedded_texts) == total - 2
    assert paper_embedding.embedding_counts(db_session, paper.file.id) == (total, total)
    paper_file = file_of(db_session, paper)
    assert paper_file.embedding_error_code is None and paper_file.embedding_attempts == 2


@pytest.mark.db
def test_another_models_vectors_are_cleared_and_everything_is_re_embedded(
    db_session: Session, scope, extracted, owner_id
) -> None:
    paper = extracted()
    paper_embedding.run_embedding(scope, FakeEmbedder("old-model@1"), paper.file.id)
    new = FakeEmbedder("new-model@2")
    assert paper_embedding.files_to_embed(db_session, new.model_id) == [paper.file.id]

    paper_embedding.request_embedding(db_session, owner_id, paper.id, new.model_id)
    assert paper_embedding.embedding_counts(db_session, paper.file.id)[0] == 0  # never a mix of two models
    assert paper_embedding.run_embedding(scope, new, paper.file.id) == "completed"

    total = len(chunks_of(db_session, paper))
    assert len(new.embedded_texts) == total
    assert file_of(db_session, paper).embedding_model == "new-model@2"


@pytest.mark.db
def test_a_save_that_stores_nothing_fails_instead_of_looping(db_session: Session, scope, extracted, monkeypatch) -> None:
    paper = extracted()
    monkeypatch.setattr(paper_embedding, "_save_batch", lambda *args: True)  # "saves" without storing
    embedder = FakeEmbedder()

    assert paper_embedding.run_embedding(scope, embedder, paper.file.id) == "failed"

    assert len(embedder.calls) == 1  # one batch, then it noticed and stopped
    assert file_of(db_session, paper).embedding_error_code == "internal_error"


# --- chunks change ------------------------------------------------------------------------------


@pytest.mark.db
def test_rebuilding_chunks_drops_their_vectors_and_sets_pending(db_session: Session, scope, extracted) -> None:
    paper = extracted()
    embedder = FakeEmbedder()
    paper_embedding.run_embedding(scope, embedder, paper.file.id)

    paper_processing.rechunk_file(db_session, paper.file.id, ChunkingConfig(chunk_size=80, overlap=0, min_tokens=5))

    paper_file = file_of(db_session, paper)
    assert paper_file.embedding_status == "pending" and paper_file.embedding_model is None
    assert paper_embedding.embedding_counts(db_session, paper.file.id)[0] == 0
    assert paper_embedding.run_embedding(scope, embedder, paper.file.id) == "completed"


@pytest.mark.db
def test_vectors_for_chunks_replaced_mid_run_are_discarded(db_session: Session, scope, extracted) -> None:
    paper = extracted()

    class RechunkingEmbedder(FakeEmbedder):
        def embed(self, texts):
            vectors = super().embed(texts)
            # While the model runs, the text is re-chunked (as a re-extraction would).
            paper_processing.rechunk_file(db_session, paper.file.id, ChunkingConfig(chunk_size=80, overlap=0, min_tokens=5))
            return vectors

    assert paper_embedding.run_embedding(scope, RechunkingEmbedder(), paper.file.id) is None

    assert paper_embedding.embedding_counts(db_session, paper.file.id)[0] == 0  # nothing stale was saved
    assert file_of(db_session, paper).embedding_status == "pending"  # ready for a fresh run


@pytest.mark.db
def test_a_failed_re_extraction_clears_the_embedding_state(db_session: Session, scope, storage, extracted, owner_id) -> None:
    paper = extracted()
    paper_embedding.run_embedding(scope, FakeEmbedder(), paper.file.id)

    storage.path_of(paper.file.storage_key).write_bytes(b"%PDF-1.7 broken")
    paper_processing.request_extraction(db_session, owner_id, paper.id)
    paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS)

    paper_file = file_of(db_session, paper)
    assert paper_file.processing_status == "failed"
    assert (paper_file.embedding_status, paper_file.embedding_model) == (None, None)
    count = db_session.scalar(select(func.count()).select_from(PaperChunk).where(PaperChunk.paper_file_id == paper.file.id))
    assert count == 0


# --- requests and refusals ---------------------------------------------------------------------


@pytest.mark.db
def test_request_embedding_refuses_papers_without_chunks_or_while_running(
    db_session: Session, scope, extracted, owner_id
) -> None:
    scanned = extracted(make_scanned_pdf())  # extraction fails: no chunks
    with pytest.raises(ConflictError, match="hasn't been extracted"):
        paper_embedding.request_embedding(db_session, owner_id, scanned.id, "m")

    paper = extracted()
    paper_embedding._claim(db_session, paper.file.id)  # a run is in progress
    with pytest.raises(ConflictError, match="already being generated"):
        paper_embedding.request_embedding(db_session, owner_id, paper.id, "m")

    stranger = user_service.ensure_user(db_session, "alan@example.org", "alan").id
    with pytest.raises(NotFoundError):
        paper_embedding.request_embedding(db_session, stranger, paper.id, "m")


@pytest.mark.db
def test_nothing_is_claimed_before_extraction_completes(db_session: Session, scope, storage, owner_id) -> None:
    paper = paper_service.upload_pdf(
        db_session, storage, owner_id, source=io.BytesIO(make_research_pdf()), filename="p.pdf",
        content_type="application/pdf", max_bytes=10 * 1024 * 1024,
    )  # fmt: skip
    embedder = FakeEmbedder()
    assert paper_embedding.run_embedding(scope, embedder, paper.file.id) is None
    assert embedder.calls == [] and file_of(db_session, paper).embedding_status is None
