"""/api/v1/comparisons: contract, validation, storage, errors. FakeLLM (from db_client)."""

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
from app.services.paper_comparison import DIMENSIONS
from app.storage import LocalFileStorage
from tests.fakes import make_research_pdf

ALAN = {DEV_USER_HEADER: "alan@example.org"}
URL = "/api/v1/comparisons"


def analysis_json(**sections) -> str:
    return json.dumps({a.key: sections.get(a.key, {"items": [], "not_found": None}) for a in ASPECTS})


def comparison_json(**dimensions) -> str:
    return json.dumps({d.key: dimensions.get(d.key, {"statements": [], "note": None}) for d in DIMENSIONS})


@pytest.fixture
def api(db_client: TestClient, tmp_path: Path) -> Iterator[TestClient]:
    storage = LocalFileStorage(tmp_path / "storage")
    settings = get_settings().model_copy(update={"chunk_size_tokens": 60, "chunk_overlap_tokens": 10, "analysis_min_similarity": -1.0})
    app.dependency_overrides[get_storage] = lambda: storage
    app.dependency_overrides[get_settings] = lambda: settings
    yield db_client


def add_paper(client: TestClient, title: str, fake_llm, *, analyze: bool = True) -> str:
    response = client.post("/api/v1/papers/upload", files={"file": (f"{title}.pdf", make_research_pdf(title=title, body_pages=2), "application/pdf")})
    assert response.status_code == 201, response.text
    paper_id = response.json()["id"]
    if analyze:
        fake_llm.reply = analysis_json(datasets={"not_found": None, "items": [
            {"text": "A collection of research papers.", "label": "Paper corpus", "sources": [1], "basis": "stated"}
        ]})  # fmt: skip
        assert client.post(f"/api/v1/papers/{paper_id}/analysis").status_code == 200
    return paper_id


@pytest.mark.db
def test_compare_then_read_list_and_delete(api: TestClient, fake_llm) -> None:
    a, b = add_paper(api, "Sparse Retrieval", fake_llm), add_paper(api, "Dense Retrieval", fake_llm)
    fake_llm.reply = comparison_json(datasets={"note": None, "statements": [
        {"kind": "similarity", "text": "Paper A and Paper B both use a paper corpus.", "sources": ["A1", "B1"], "basis": "stated"},
        {"kind": "difference", "text": "Paper A differs.", "sources": ["A1"], "basis": "stated"},
    ]})  # fmt: skip

    created = api.post(URL, json={"paper_ids": [a, b]})

    assert created.status_code == 200, created.text
    body = created.json()
    assert set(body) == {
        "id", "papers", "dimensions", "passages", "coverage", "model", "comparator_version", "generated_at", "stale", "checked", "usage",
    }  # fmt: skip
    assert [(p["letter"], p["paper_id"], p["title"]) for p in body["papers"]] == [("A", a, "Sparse Retrieval"), ("B", b, "Dense Retrieval")]
    datasets = next(d for d in body["dimensions"] if d["key"] == "datasets")
    assert datasets["comparable"] is True and datasets["aspect"] == "datasets"
    assert [c["status"] for c in datasets["cells"]] == ["found", "found"]
    shown, rejected = datasets["statements"]
    assert shown["status"] == "stated" and shown["sources"] == [{"letter": "A", "number": 1}, {"letter": "B", "number": 1}]
    assert rejected["status"] == "unsupported" and rejected["problems"] == ["one_paper_cited"]
    (passage,) = body["passages"]["A"]
    assert passage["number"] == 1 and passage["page_label"] == "p. 1" and passage["supplied"] is True
    assert "each_involved_paper_is_cited" in body["checked"]

    stored = api.get(f"{URL}/{body['id']}")
    assert stored.status_code == 200 and stored.json() == body
    listed = api.get(URL).json()["items"]
    assert [(c["id"], c["counts"]) for c in listed] == [(body["id"], {"similarity": 1, "difference": 0, "conflict": 0})]
    assert api.get(URL, headers=ALAN).json() == {"items": []}
    assert api.get(f"{URL}/{body['id']}", headers=ALAN).status_code == 404

    again = api.post(URL, json={"paper_ids": [b, a]})  # the same set: replaced, same id
    assert again.json()["id"] == body["id"] and [p["letter"] for p in again.json()["papers"]] == ["A", "B"]
    assert again.json()["papers"][0]["paper_id"] == b

    assert api.delete(f"{URL}/{body['id']}", headers=ALAN).status_code == 404
    assert api.delete(f"{URL}/{body['id']}").status_code == 204
    assert api.get(f"{URL}/{body['id']}").status_code == 404


@pytest.mark.db
def test_errors(api: TestClient, fake_llm) -> None:
    a, b = add_paper(api, "One", fake_llm), add_paper(api, "Two", fake_llm)
    unread = add_paper(api, "Unread", fake_llm, analyze=False)
    calls = len(fake_llm.calls)

    for body in ({"paper_ids": [a]}, {"paper_ids": [a, a]}, {"paper_ids": [str(uuid.uuid7()) for _ in range(6)]}, {"paper_ids": ["x", a]}, {}):
        assert api.post(URL, json=body).status_code == 422, body
    assert api.post(URL, json={"paper_ids": [a, str(uuid.uuid7())]}).status_code == 404
    assert api.post(URL, json={"paper_ids": [a, b]}, headers=ALAN).status_code == 404
    response = api.post(URL, json={"paper_ids": [a, unread]})
    assert response.status_code == 409 and "Analyze this paper first: Unread" in response.json()["detail"]
    assert len(fake_llm.calls) == calls  # none of those reached the model

    fake_llm.reply = "Not JSON."
    bad = api.post(URL, json={"paper_ids": [a, b]})
    assert bad.status_code == 502 and bad.json()["code"] == "bad_response"
    assert api.get(URL).json() == {"items": []}  # nothing stored

    fake_llm.error = LLMError("rate_limited", "Slow down.", retry_after=7)
    limited = api.post(URL, json={"paper_ids": [a, b]})
    assert limited.status_code == 429 and limited.headers["retry-after"] == "7"
    assert api.get(f"{URL}/{uuid.uuid7()}").status_code == 404
