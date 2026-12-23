"""GET/POST /api/v1/papers/{id}/analysis: contract, storage, errors. FakeLLM (from db_client)."""

import json
import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_storage
from app.api.dev_identity import DEV_USER_HEADER
from app.core.config import get_settings
from app.main import app
from app.services.errors import LLMError
from app.services.paper_analysis import ASPECTS
from app.storage import LocalFileStorage
from tests.fakes import make_research_pdf, make_scanned_pdf

ALAN = {DEV_USER_HEADER: "alan@example.org"}


def model_json(**sections) -> str:
    return json.dumps({a.key: sections.get(a.key, {"items": [], "not_found": None}) for a in ASPECTS})


@pytest.fixture
def api(db_client: TestClient, tmp_path: Path) -> Iterator[TestClient]:
    storage = LocalFileStorage(tmp_path / "storage")
    # min_similarity -1: FakeEmbedder's similarities are ≈ 0, so every aspect retrieves its top k.
    settings = get_settings().model_copy(update={"chunk_size_tokens": 60, "chunk_overlap_tokens": 10, "analysis_min_similarity": -1.0})
    app.dependency_overrides[get_storage] = lambda: storage
    app.dependency_overrides[get_settings] = lambda: settings
    yield db_client


def add_paper(client: TestClient, title: str = "A Paper", data: bytes | None = None) -> str:
    pdf = data if data is not None else make_research_pdf(title=title, body_pages=3)
    response = client.post("/api/v1/papers/upload", files={"file": (f"{title}.pdf", pdf, "application/pdf")})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def url(paper_id: str) -> str:
    return f"/api/v1/papers/{paper_id}/analysis"


@pytest.mark.db
def test_analyze_then_read_the_stored_analysis(api: TestClient, fake_llm) -> None:
    paper_id = add_paper(api, "Sparse Retrieval")
    assert api.get(url(paper_id)).status_code == 404  # not analyzed yet
    fake_llm.reply = model_json(datasets={"not_found": None, "items": [
        {"text": "A collection of research papers.", "label": "Paper corpus", "sources": [2], "basis": "stated"}
    ]})  # fmt: skip

    created = api.post(url(paper_id))

    assert created.status_code == 200, created.text
    body = created.json()
    assert set(body) == {
        "paper_id", "paper_title", "sections", "passages", "coverage", "model", "analyzer_version",
        "generated_at", "stale", "checked", "usage",
    }  # fmt: skip
    assert body["paper_title"] == "Sparse Retrieval" and body["model"] == "fake-llm" and body["stale"] is None
    assert [s["key"] for s in body["sections"]] == [a.key for a in ASPECTS]
    datasets = next(s for s in body["sections"] if s["key"] == "datasets")
    assert datasets["status"] == "found"
    assert datasets["items"][0] == {
        "text": "A collection of research papers.", "label": "Paper corpus", "basis": "stated", "status": "stated",
        "sources": [2], "invalid_sources": [], "unmatched_numbers": [], "unmatched_quotes": [],
    }  # fmt: skip
    passage = body["passages"][1]
    assert passage["number"] == 2 and set(passage) == {
        "number", "chunk_index", "kind", "section", "page_label", "text", "start_page", "start_offset", "end_page", "end_offset",
    }  # fmt: skip
    assert passage["page_label"] in (f"p. {passage['start_page']}", f"pp. {passage['start_page']}–{passage['end_page']}")
    assert body["coverage"]["passages_analyzed"] == len(body["passages"])
    assert len(fake_llm.calls) == 1 and fake_llm.calls[0]["response_schema"] is not None

    stored = api.get(url(paper_id))
    assert stored.status_code == 200 and stored.json() == body  # read back without calling the model
    assert len(fake_llm.calls) == 1

    listed = api.get("/api/v1/analyses").json()["items"]
    assert listed == [{"paper_id": paper_id, "generated_at": body["generated_at"], "model": "fake-llm", "stale": None, "sections_found": 1}]
    assert api.get("/api/v1/analyses", headers=ALAN).json() == {"items": []}  # only the user's own


@pytest.mark.db
def test_errors(api: TestClient, fake_llm) -> None:
    scanned = add_paper(api, "Scanned", make_scanned_pdf())
    response = api.post(url(scanned))
    assert response.status_code == 409 and "extracted" in response.json()["detail"]

    paper_id = add_paper(api)
    assert api.post(url(paper_id), headers=ALAN).status_code == 404
    assert api.get(url(paper_id), headers=ALAN).status_code == 404
    assert api.post(url(str(uuid.uuid7()))).status_code == 404

    fake_llm.reply = "Not JSON at all."
    bad = api.post(url(paper_id))
    assert bad.status_code == 502 and bad.json()["code"] == "bad_response"
    assert api.get(url(paper_id)).status_code == 404  # nothing stored

    fake_llm.error = LLMError("rate_limited", "Slow down.", retry_after=9)
    limited = api.post(url(paper_id))
    assert limited.status_code == 429 and limited.headers["retry-after"] == "9"
