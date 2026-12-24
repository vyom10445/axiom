"""/api/v1/research-workflows (§4.21): start from a workspace, the background run (the
TestClient runs background tasks before returning), progress and the synthesis with its
evidence, resume, validation and ownership. Each test is its own user, so the real
Library never counts. FakeLLM (from db_client) plays each step's reply in order."""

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
from app.services import research_synthesis
from app.services.errors import LLMError
from app.services.paper_comparison import DIMENSIONS
from app.storage import LocalFileStorage
from tests.fakes import analysis_json, found, item, make_research_pdf

URL = "/api/v1/research-workflows"


def user() -> dict[str, str]:
    return {DEV_USER_HEADER: f"wf-{uuid.uuid4().hex[:12]}@example.org"}


@pytest.fixture
def api(db_client: TestClient, tmp_path: Path) -> Iterator[TestClient]:
    storage = LocalFileStorage(tmp_path / "storage")
    settings = get_settings().model_copy(update={"chunk_size_tokens": 60, "chunk_overlap_tokens": 10, "analysis_min_similarity": -1.0})
    app.dependency_overrides[get_storage] = lambda: storage
    app.dependency_overrides[get_settings] = lambda: settings
    yield db_client


def workspace_with(client: TestClient, me: dict, fake_llm, *titles: str, analyze: bool = True) -> tuple[str, list[str]]:
    workspace = client.post("/api/v1/workspaces", json={"name": f"Reading group {uuid.uuid4().hex[:6]}"}, headers=me).json()["id"]
    ids = []
    for title in titles:
        response = client.post(
            "/api/v1/papers/upload", data={"workspace_id": workspace},
            files={"file": (f"{title}.pdf", make_research_pdf(title=title, body_pages=2), "application/pdf")}, headers=me,
        )  # fmt: skip
        assert response.status_code == 201, response.text
        ids.append(response.json()["id"])
        if analyze:
            fake_llm.reply = analysis_json(limitations=found(item("Only English text.", sources=[1])))
            assert client.post(f"/api/v1/papers/{ids[-1]}/analysis", headers=me).status_code == 200
    return workspace, ids


COMPARISON = json.dumps({d.key: {"statements": [], "note": None} for d in DIMENSIONS} | {
    "limitations": {"statements": [{"kind": "similarity", "text": "Paper A and Paper B evaluate only English text.", "sources": ["A1", "B1"], "basis": "stated"}], "note": None},
})  # fmt: skip
GAPS = json.dumps({"gaps": [{
    "kind": "repeated_limitation", "title": "English only", "description": "Both papers evaluate only English text.",
    "rationale": "Paper A and Paper B say so.", "basis": "stated", "sources": ["A1", "B1"], "research_question": None, "search_query": "multilingual",
}]})  # fmt: skip


def synthesis(**sections) -> str:
    return json.dumps({key: sections.get(key, []) for key, _, _ in research_synthesis.SECTIONS})


@pytest.mark.db
def test_start_run_and_read_the_synthesis_with_its_evidence(api: TestClient, fake_llm) -> None:
    me = user()
    workspace, (a, b) = workspace_with(api, me, fake_llm, "Sparse Retrieval", "Dense Retrieval")
    fake_llm.replies = [COMPARISON, GAPS, synthesis(
        limitations=[{"text": "Paper A and Paper B evaluate only English text.", "statements": ["C1", "G1"]}],
        overview=[{"text": "One method is clearly the strongest.", "statements": []}],
    )]  # fmt: skip
    calls = len(fake_llm.calls)

    started = api.post(URL, json={"workspace_id": workspace, "paper_ids": [a, b]}, headers=me)

    assert started.status_code == 202, started.text
    assert started.json()["status"] == "queued" and started.json()["steps_total"] == 5
    body = api.get(f"{URL}/{started.json()['id']}", headers=me).json()  # the background task has run
    assert body["status"] == "completed", body["steps"]
    assert [s["status"] for s in body["steps"]] == ["skipped", "skipped", "completed", "completed", "completed"]
    assert body["llm_requests"] == 3 and len(fake_llm.calls) - calls == 3
    assert [(p["letter"], p["paper_id"]) for p in body["papers"]] == [("A", a), ("B", b)]
    assert body["workspace"]["id"] == workspace and body["comparison_id"] and body["gap_analysis_id"]
    syn = body["synthesis"]
    (limitation,) = next(s for s in syn["sections"] if s["key"] == "limitations")["sentences"]
    assert limitation["status"] == "supported" and limitation["basis"] == "stated"
    for ref in limitation["sources"]:  # sentence → statements → passages, all in the response
        assert any(p["number"] == ref["number"] for p in syn["passages"][ref["letter"]])
    assert set(limitation["statements"]) <= set(syn["statements"])
    (unsupported,) = next(s for s in syn["sections"] if s["key"] == "overview")["sentences"]
    assert unsupported["status"] == "unsupported" and unsupported["problems"] == ["no_valid_statements"]
    assert syn["recurring_limitations"]["across_papers"] == ["G1"]
    assert syn["sources"] == {"comparison_id": body["comparison_id"], "gap_analysis_id": body["gap_analysis_id"]}

    listed = api.get(URL, params={"workspace_id": workspace}, headers=me).json()["items"]
    assert [w["id"] for w in listed] == [body["id"]] and "synthesis" not in listed[0]
    assert api.get(URL, headers=user()).json()["items"] == []
    assert api.get(f"{URL}/{body['id']}", headers=user()).status_code == 404  # another user's run
    assert api.delete(f"{URL}/{body['id']}", headers=me).status_code == 204
    assert api.get(f"{URL}/{body['id']}", headers=me).status_code == 404
    assert api.get(f"/api/v1/comparisons/{body['comparison_id']}", headers=me).status_code == 200  # the services' records stay


@pytest.mark.db
def test_a_failed_step_is_reported_and_resumed(api: TestClient, fake_llm) -> None:
    me = user()
    workspace, papers = workspace_with(api, me, fake_llm, "Sparse Retrieval", "Dense Retrieval")
    fake_llm.replies = [LLMError("quota_exhausted", "The daily request limit is used up.")]
    started = api.post(URL, json={"workspace_id": workspace, "paper_ids": papers}, headers=me).json()
    body = api.get(f"{URL}/{started['id']}", headers=me).json()
    assert body["status"] == "failed" and body["current_step"] == "Compare their findings and methods"
    assert body["steps"][2]["error"] == {"code": "quota_exhausted", "message": "The daily request limit is used up.", "retry_after": None}
    assert body["synthesis"] is None

    fake_llm.replies = [COMPARISON, GAPS, synthesis()]
    resumed = api.post(f"{URL}/{body['id']}/resume", headers=me)
    assert resumed.status_code == 202
    assert api.get(f"{URL}/{body['id']}", headers=me).json()["status"] == "completed"
    assert api.post(f"{URL}/{body['id']}/resume", headers=me).status_code == 409


@pytest.mark.db
def test_what_is_refused_before_anything_runs(api: TestClient, fake_llm) -> None:
    me = user()
    workspace, (a, b) = workspace_with(api, me, fake_llm, "Sparse Retrieval", "Dense Retrieval")
    other, (c,) = workspace_with(api, me, fake_llm, "Elsewhere")
    calls = len(fake_llm.calls)
    post = lambda body, who=me: api.post(URL, json=body, headers=who)  # noqa: E731
    assert post({"workspace_id": workspace, "paper_ids": [a]}).status_code == 422  # one paper
    assert post({"workspace_id": workspace, "paper_ids": [a, a]}).status_code == 422
    refused = post({"workspace_id": workspace, "paper_ids": [a, c]})
    assert refused.status_code == 422 and "Elsewhere" in refused.json()["detail"]
    assert post({"workspace_id": workspace, "paper_ids": [a, b]}, user()).status_code == 404  # not their workspace
    assert post({"workspace_id": str(uuid.uuid4()), "paper_ids": [a, b]}).status_code == 404
    assert post({"workspace_id": workspace, "paper_ids": [a, b], "extra": 1}).status_code == 422
    assert len(fake_llm.calls) == calls  # nothing was spent
    assert api.get(URL, headers=me).json()["items"] == []
