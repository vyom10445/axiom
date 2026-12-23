"""Fixtures shared by service tests that need real analyzed papers (comparison, gaps):
upload → extract → embed (FakeEmbedder) → analyze (FakeLLM), all in the rolled-back
test session. A test module's own fixture of the same name takes precedence."""

import io
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import pytest
from sqlalchemy.orm import Session

from app.models import Paper
from app.services import paper_analysis, paper_embedding, paper_processing
from app.services import papers as paper_service
from app.services import users as user_service
from app.services.chunking import ChunkingConfig
from app.storage import LocalFileStorage
from tests.fakes import ANALYSIS, FakeEmbedder, FakeLLM, analysis_json, make_research_pdf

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
def embedder() -> FakeEmbedder:
    return FakeEmbedder()


@pytest.fixture
def analyzed(db_session: Session, scope, storage, owner_id, embedder):
    """A paper whose abstract (passage 1) is `abstract`, analyzed with the given sections."""

    def _add(title: str, abstract: str, *, owner: uuid.UUID | None = None, **sections) -> Paper:
        owner = owner or owner_id
        paper = paper_service.upload_pdf(
            db_session, storage, owner,
            source=io.BytesIO(make_research_pdf(title=title, abstract=abstract, body_pages=2)),
            filename=f"{title}.pdf", content_type="application/pdf", max_bytes=10 * 1024 * 1024,
        )  # fmt: skip
        paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS)
        paper_embedding.run_embedding(scope, embedder, paper.file.id)
        db_session.expire_all()
        paper_analysis.analyze_paper(db_session, embedder, FakeLLM(analysis_json(**sections)), owner, paper.id, **ANALYSIS)
        return db_session.get(Paper, paper.id)

    return _add
