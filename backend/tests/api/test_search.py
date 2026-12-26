"""POST /api/v1/search: the contract, scope, defaults, validation and error statuses.

Ranking itself is tested in tests/services/test_retrieval.py; here the HTTP layer.
"""

import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.api.deps import get_storage
from app.core.config import get_settings
from app.main import app
from app.models import PaperChunk, PaperFile
from app.storage import LocalFileStorage
from tests.fakes import make_research_pdf, make_scanned_pdf
from tests.identity import TEST_USER_HEADER

URL = "/api/v1/search"
ALAN = {TEST_USER_HEADER: "alan@example.org"}


@pytest.fixture
def api(db_client: TestClient, tmp_path: Path) -> Iterator[TestClient]:
    storage = LocalFileStorage(tmp_path / "storage")
    # Small chunks: a chunk's text then fits in a query (max 1000 characters).
    settings = get_settings().model_copy(update={"chunk_size_tokens": 60, "chunk_overlap_tokens": 10})
    app.dependency_overrides[get_storage] = lambda: storage
    app.dependency_overrides[get_settings] = lambda: settings
    yield db_client  # db_client clears every override afterwards


def add_paper(client: TestClient, title: str, data: bytes | None = None, headers: dict | None = None) -> str:
    """Upload; with db_client the background extraction and embedding run before this returns."""
    pdf = data if data is not None else make_research_pdf(title=title, body_pages=2)
    response = client.post("/api/v1/papers/upload", files={"file": (f"{title}.pdf", pdf, "application/pdf")}, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def a_chunk(client: TestClient, paper_id: str, index: int = 0) -> dict:
    """Chunk 0 holds the paper's title, so its text is unique to that paper (the test
    papers share their body text)."""
    return client.get(f"/api/v1/papers/{paper_id}/chunks").json()["chunks"][index]


@pytest.mark.db
def test_search_returns_ranked_chunks_with_their_paper_and_location(api: TestClient, fake_embedder) -> None:
    paper_id = add_paper(api, "Attention Is All You Need")
    chunk = a_chunk(api, paper_id)

    response = api.post(URL, json={"query": chunk["text"], "top_k": 3, "min_similarity": -1})

    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == {
        "query", "model", "top_k", "min_similarity", "results", "below_threshold",
        "searched_paper_count", "searched_chunk_count", "unsearchable",
    }  # fmt: skip
    assert body["model"] == fake_embedder.model_id and body["top_k"] == 3
    assert body["searched_paper_count"] == 1 and body["searched_chunk_count"] > 3
    assert [hit["rank"] for hit in body["results"]] == [1, 2, 3]
    best = body["results"][0]
    assert set(best) == {
        "rank", "similarity", "paper_id", "paper_title", "chunk_index", "text", "section",
        "start_page", "start_offset", "end_page", "end_offset", "token_count",
    }  # fmt: skip
    assert best["paper_id"] == paper_id and best["paper_title"] == "Attention Is All You Need"
    assert best["chunk_index"] == chunk["chunk_index"] and abs(best["similarity"] - 1) < 1e-5
    assert (best["start_page"], best["start_offset"], best["end_page"], best["end_offset"]) == (
        chunk["start_page"], chunk["start_offset"], chunk["end_page"], chunk["end_offset"],
    )  # fmt: skip


@pytest.mark.db
def test_the_default_threshold_comes_from_settings(api: TestClient) -> None:
    add_paper(api, "A Paper")

    body = api.post(URL, json={"query": "an unrelated question", "top_k": 4}).json()

    # Fake vectors of different texts are nearly orthogonal: nothing reaches the real default.
    assert body["min_similarity"] == get_settings().search_min_similarity == 0.62
    assert body["results"] == [] and body["below_threshold"] == 4


@pytest.mark.db
def test_search_within_one_paper_and_a_workspace(api: TestClient) -> None:
    first, second = add_paper(api, "First"), add_paper(api, "Second")
    workspace = api.post("/api/v1/workspaces", json={"name": "Thesis"}).json()["id"]
    api.put(f"/api/v1/papers/{second}/workspaces/{workspace}")
    query = {"query": a_chunk(api, first)["text"], "top_k": 50, "min_similarity": -1}

    within = api.post(URL, json={**query, "paper_ids": [second]}).json()
    assert {hit["paper_id"] for hit in within["results"]} == {second}

    in_workspace = api.post(URL, json={**query, "workspace_id": workspace}).json()
    assert {hit["paper_id"] for hit in in_workspace["results"]} == {second}

    everywhere = api.post(URL, json=query).json()
    assert everywhere["results"][0]["paper_id"] == first and everywhere["searched_paper_count"] == 2


@pytest.mark.db
def test_unsearchable_papers_are_listed(api: TestClient) -> None:
    add_paper(api, "Ready")
    scanned = add_paper(api, "Scanned", data=make_scanned_pdf())

    body = api.post(URL, json={"query": "q"}).json()

    assert body["unsearchable"] == [{"paper_id": scanned, "title": "Scanned", "reason": "not_extracted"}]
    assert body["searched_paper_count"] == 1


@pytest.mark.db
def test_other_users_papers_are_not_found(api: TestClient) -> None:
    paper_id = add_paper(api, "Mine")

    assert api.post(URL, json={"query": "q", "paper_ids": [paper_id]}, headers=ALAN).status_code == 404
    assert api.post(URL, json={"query": "q", "paper_ids": [str(uuid.uuid7())]}).status_code == 404
    assert api.post(URL, json={"query": "q", "workspace_id": str(uuid.uuid7())}).status_code == 404
    alan = api.post(URL, json={"query": "q"}, headers=ALAN).json()
    assert alan["results"] == [] and alan["searched_paper_count"] == 0


@pytest.mark.db
def test_an_unavailable_model_is_a_503(api: TestClient, fake_embedder) -> None:
    add_paper(api, "A Paper")
    fake_embedder.fail_after = 0

    response = api.post(URL, json={"query": "q"})

    assert response.status_code == 503 and response.json()["detail"]


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"query": "   "},
        {"query": "x" * 1001},
        {"query": "q", "top_k": 0},
        {"query": "q", "top_k": 51},
        {"query": "q", "paper_ids": []},
        {"query": "q", "paper_ids": [str(uuid.uuid7()) for _ in range(101)]},
        {"query": "q", "paper_ids": ["not-a-uuid"]},
        {"query": "q", "min_similarity": 1.5},
        {"query": "q", "unknown": True},
    ],
)
def test_invalid_requests_are_422(signed_in_client: TestClient, body: dict) -> None:
    assert signed_in_client.post(URL, json=body).status_code == 422


@pytest.mark.db
def test_reference_lists_are_never_results(api: TestClient, db_session: Session) -> None:
    """A cited title matches a question on its subject, and says nothing about it."""
    paper_id = add_paper(api, "On Ovens")
    chunk = a_chunk(api, paper_id)
    query = {"query": chunk["text"], "top_k": 50, "min_similarity": -1}
    before = api.post(URL, json=query).json()
    assert before["results"][0]["chunk_index"] == chunk["chunk_index"]

    file_id = select(PaperFile.id).where(PaperFile.paper_id == uuid.UUID(paper_id))
    db_session.execute(
        update(PaperChunk)
        .where(PaperChunk.chunk_index == chunk["chunk_index"], PaperChunk.paper_file_id.in_(file_id))
        .values(section="References")
    )
    after = api.post(URL, json=query).json()

    assert after["searched_chunk_count"] == before["searched_chunk_count"] - 1
    assert chunk["chunk_index"] not in {hit["chunk_index"] for hit in after["results"]}
