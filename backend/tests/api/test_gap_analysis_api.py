"""/api/v1/gap-analyses: contract, corpus from papers or a workspace, validation, storage,
errors. FakeLLM (from db_client)."""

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
from app.storage import LocalFileStorage
from tests.fakes import analysis_json, found, item, make_research_pdf

ALAN = {DEV_USER_HEADER: "alan@example.org"}
URL = "/api/v1/gap-analyses"


def gaps_json(*gaps) -> str:
    return json.dumps({"gaps": list(gaps)})


def gap(kind, sources, basis, rationale="Paper A and Paper B both say so.") -> dict:
    return {
        "kind": kind, "title": "English only", "description": "Both papers evaluate only English text.", "rationale": rationale,
        "basis": basis, "sources": sources, "research_question": None, "search_query": "multilingual evaluation",
    }  # fmt: skip


@pytest.fixture
def api(db_client: TestClient, tmp_path: Path) -> Iterator[TestClient]:
    storage = LocalFileStorage(tmp_path / "storage")
    settings = get_settings().model_copy(update={"chunk_size_tokens": 60, "chunk_overlap_tokens": 10, "analysis_min_similarity": -1.0})
    app.dependency_overrides[get_storage] = lambda: storage
    app.dependency_overrides[get_settings] = lambda: settings
    yield db_client


def add_paper(client: TestClient, title: str, fake_llm, *, analyze: bool = True, year: int | None = None) -> str:
    response = client.post("/api/v1/papers/upload", files={"file": (f"{title}.pdf", make_research_pdf(title=title, body_pages=2), "application/pdf")})
    assert response.status_code == 201, response.text
    paper_id = response.json()["id"]
    if year:
        assert client.patch(f"/api/v1/papers/{paper_id}", json={"publication_year": year}).status_code == 200
    if analyze:
        fake_llm.reply = analysis_json(limitations=found(item("Only English text.", sources=[1])))
        assert client.post(f"/api/v1/papers/{paper_id}/analysis").status_code == 200
    return paper_id


@pytest.mark.db
def test_find_gaps_then_read_list_and_delete(api: TestClient, fake_llm) -> None:
    a, b = add_paper(api, "Sparse Retrieval", fake_llm), add_paper(api, "Dense Retrieval", fake_llm)
    fake_llm.reply = gaps_json(
        gap("repeated_limitation", ["A1", "B1"], "stated"),
        gap("opportunity", ["A1", "B1"], "pattern"),
        gap("repeated_limitation", ["A1"], "stated", rationale="Paper A says so."),
    )

    created = api.post(URL, json={"paper_ids": [a, b]})

    assert created.status_code == 200, created.text
    body = created.json()
    assert set(body) == {"id", "papers", "corpus", "gaps", "stated", "passages", "model", "finder_version", "generated_at", "stale", "checked", "usage"}
    assert [(p["letter"], p["paper_id"]) for p in body["papers"]] == [("A", a), ("B", b)]
    assert body["corpus"]["size"] == 2 and body["corpus"]["workspace"] is None
    stated, opportunity, rejected = body["gaps"]
    assert stated["status"] == "stated" and stated["adjustment"] is None and stated["search_query"] == "multilingual evaluation"
    assert opportunity["status"] == "hypothesis" and opportunity["adjustment"] == {"from": "pattern", "reason": "opportunity_is_hypothesis", "papers": []}
    assert rejected["status"] == "unsupported" and rejected["problems"] == ["needs_two_papers"]
    assert [i["text"] for i in body["stated"][0]["limitations"]] == ["Only English text."]
    assert body["passages"]["A"][0]["number"] == 1 and body["passages"]["A"][0]["supplied"] is True
    assert "stated_level_rests_on_stated_analysis_items" in body["checked"]

    assert api.get(f"{URL}/{body['id']}").json() == body
    listed = api.get(URL).json()["items"]
    assert [(g["id"], g["counts"]) for g in listed] == [(body["id"], {"stated": 1, "pattern": 0, "hypothesis": 1})]
    assert api.get(URL, headers=ALAN).json() == {"items": []}
    assert api.get(f"{URL}/{body['id']}", headers=ALAN).status_code == 404

    assert api.post(URL, json={"paper_ids": [b, a]}).json()["id"] == body["id"]  # the same set: replaced
    assert api.delete(f"{URL}/{body['id']}", headers=ALAN).status_code == 404
    assert api.delete(f"{URL}/{body['id']}").status_code == 204
    assert api.get(f"{URL}/{body['id']}").status_code == 404


@pytest.mark.db
def test_a_workspace_is_a_corpus(api: TestClient, fake_llm) -> None:
    a = add_paper(api, "Newer", fake_llm, year=2022)
    b = add_paper(api, "Older", fake_llm, year=2018)
    unread = add_paper(api, "Unread", fake_llm, analyze=False)
    workspace = api.post("/api/v1/workspaces", json={"name": "Retrieval"}).json()["id"]
    for paper in (a, b, unread):
        assert api.put(f"/api/v1/papers/{paper}/workspaces/{workspace}").status_code in (200, 204)
    fake_llm.reply = gaps_json()

    body = api.post(URL, json={"workspace_id": workspace}).json()

    assert [p["title"] for p in body["papers"]] == ["Older", "Newer"]
    assert body["corpus"]["workspace"] == {"id": workspace, "name": "Retrieval"}
    assert body["corpus"]["not_analyzed"] == [{"paper_id": unread, "title": "Unread"}]
    assert api.get(URL).json()["items"][0]["workspace"] == {"id": workspace, "name": "Retrieval"}

    alone = api.post("/api/v1/workspaces", json={"name": "Alone"}).json()["id"]
    api.put(f"/api/v1/papers/{a}/workspaces/{alone}")
    refused = api.post(URL, json={"workspace_id": alone})
    assert refused.status_code == 409 and "1 of 1 is analyzed" in refused.json()["detail"]
    assert api.post(URL, json={"workspace_id": str(uuid.uuid7())}).status_code == 404
    assert api.post(URL, json={"workspace_id": workspace}, headers=ALAN).status_code == 404


@pytest.mark.db
def test_errors(api: TestClient, fake_llm) -> None:
    a, b = add_paper(api, "One", fake_llm), add_paper(api, "Two", fake_llm)
    unread = add_paper(api, "Unread", fake_llm, analyze=False)
    calls = len(fake_llm.calls)

    for body in (
        {"paper_ids": [a]},
        {"paper_ids": [a, a]},
        {"paper_ids": [str(uuid.uuid7()) for _ in range(11)]},
        {"paper_ids": ["x", a]},
        {},
        {"paper_ids": [a, b], "workspace_id": str(uuid.uuid7())},
    ):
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
