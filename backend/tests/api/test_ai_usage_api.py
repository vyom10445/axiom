"""The daily AI limit through HTTP: the count, the refusal, and every AI route behind it."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi import APIRouter
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.deps import get_llm, get_metered_llm, get_storage
from app.api.router import api_router
from app.core.config import get_settings
from app.main import app
from app.models import ResearchWorkflow
from app.services import ai_usage, users
from app.storage.local import LocalFileStorage
from tests.fakes import FakeLLM, make_research_pdf
from tests.identity import TEST_USER_HEADER

URL = "/api/v1/ai-usage"
ADA = {TEST_USER_HEADER: "ada@example.org"}
GRACE = {TEST_USER_HEADER: "grace@example.org"}


@pytest.fixture
def limit_of_one(db_client: TestClient, tmp_path: Path) -> TestClient:
    settings = get_settings().model_copy(update={"ai_daily_requests": 1, "chunk_size_tokens": 60, "chunk_overlap_tokens": 10})
    storage = LocalFileStorage(tmp_path / "storage")
    app.dependency_overrides[get_storage] = lambda: storage
    app.dependency_overrides[get_settings] = lambda: settings
    return db_client


def uploaded(client: TestClient, headers: dict[str, str]) -> str:
    files = {"file": ("ovens.pdf", make_research_pdf(title="On Ovens"), "application/pdf")}
    response = client.post("/api/v1/papers/upload", files=files, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def ask(client: TestClient, paper_id: str, headers: dict[str, str]):
    chunk = client.get(f"/api/v1/papers/{paper_id}/chunks", headers=headers).json()["chunks"][0]
    question = chunk["text"][:900]
    return client.post(f"/api/v1/papers/{paper_id}/questions", json={"question": question}, headers=headers)


@pytest.mark.db
def test_the_last_request_is_answered_the_next_refused_and_others_are_unaffected(limit_of_one: TestClient, fake_llm: FakeLLM) -> None:
    client = limit_of_one
    fresh = client.get(URL, headers=ADA).json()
    assert (fresh["limit"], fresh["used"], fresh["remaining"]) == (1, 0, 1)
    paper_id = uploaded(client, ADA)

    assert ask(client, paper_id, ADA).status_code == 200
    assert client.get(URL, headers=ADA).json()["remaining"] == 0

    refused = ask(client, paper_id, ADA)
    assert refused.status_code == 429
    assert refused.json()["code"] == "daily_limit_reached"
    assert 0 < int(refused.headers["Retry-After"]) <= 86_400
    assert len(fake_llm.calls) == 1

    assert ask(client, uploaded(client, GRACE), GRACE).status_code == 200


@pytest.mark.db
def test_a_question_the_paper_does_not_cover_costs_nothing(limit_of_one: TestClient, fake_llm: FakeLLM) -> None:
    paper_id = uploaded(limit_of_one, ADA)
    response = limit_of_one.post(f"/api/v1/papers/{paper_id}/questions", json={"question": "zzz qqq xxx"}, headers=ADA)
    assert response.json()["status"] == "no_relevant_passages"
    assert fake_llm.calls == [] and limit_of_one.get(URL, headers=ADA).json()["used"] == 0


@pytest.mark.db
def test_a_workflow_stops_at_the_limit_and_can_be_resumed(limit_of_one: TestClient, db_session: Session) -> None:
    client = limit_of_one
    papers = [uploaded(client, ADA)]
    files = {"file": ("bread.pdf", make_research_pdf(title="On Bread"), "application/pdf")}
    papers.append(client.post("/api/v1/papers/upload", files=files, headers=ADA).json()["id"])
    workspace = client.post("/api/v1/workspaces", json={"name": "Baking"}, headers=ADA).json()["id"]
    for paper in papers:
        client.put(f"/api/v1/papers/{paper}/workspaces/{workspace}", headers=ADA)
    ada = users.ensure_user(db_session, "ada@example.org", display_name="ada")
    ai_usage.reserve(db_session, ada.id, 1)

    started = client.post("/api/v1/research-workflows", json={"workspace_id": workspace, "paper_ids": papers}, headers=ADA)

    assert started.status_code == 202, started.text
    db_session.expire_all()
    workflow = db_session.get(ResearchWorkflow, started.json()["id"])
    assert workflow.status == "failed"
    assert workflow.steps[0]["error"]["code"] == "daily_limit_reached"
    assert client.post(f"/api/v1/research-workflows/{workflow.id}/resume", headers=ADA).status_code == 202


def depends_on(dependant: Dependant, call: object) -> bool:
    return any(d.call is call or depends_on(d, call) for d in dependant.dependencies)


def api_routes(router: APIRouter) -> Iterator[APIRoute]:
    for route in router.routes:
        if isinstance(route, APIRoute):
            yield route
        elif included := getattr(route, "original_router", None):  # FastAPI keeps included routers whole
            yield from api_routes(included)


def test_every_route_that_uses_the_model_is_metered() -> None:
    """A new AI feature that took the shared client directly would have no limit."""
    routes = [r for r in api_routes(api_router) if depends_on(r.dependant, get_llm)]
    unmetered = {r.path for r in routes if not depends_on(r.dependant, get_metered_llm)}
    assert unmetered == {"/health/llm"}  # reads the configuration, never generates
    assert len(routes) >= 7
