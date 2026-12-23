"""POST /api/v1/papers/{id}/questions: the contract, statuses, and error mapping.
FakeLLM (from db_client) answers; the workflow itself is tested in tests/services/test_paper_qa.py."""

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
from tests.fakes import make_research_pdf, make_scanned_pdf

ALAN = {DEV_USER_HEADER: "alan@example.org"}


@pytest.fixture
def api(db_client: TestClient, tmp_path: Path) -> Iterator[TestClient]:
    storage = LocalFileStorage(tmp_path / "storage")
    settings = get_settings().model_copy(update={"chunk_size_tokens": 60, "chunk_overlap_tokens": 10})
    app.dependency_overrides[get_storage] = lambda: storage
    app.dependency_overrides[get_settings] = lambda: settings
    yield db_client


def add_paper(client: TestClient, title: str = "A Paper", data: bytes | None = None) -> str:
    pdf = data if data is not None else make_research_pdf(title=title, body_pages=3)
    response = client.post("/api/v1/papers/upload", files={"file": (f"{title}.pdf", pdf, "application/pdf")})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def url(paper_id: str) -> str:
    return f"/api/v1/papers/{paper_id}/questions"


def a_question(client: TestClient, paper_id: str) -> str:
    """A chunk's own text: the fake embedder then finds that chunk with similarity 1."""
    return client.get(f"/api/v1/papers/{paper_id}/chunks").json()["chunks"][3]["text"]


@pytest.mark.db
def test_an_answer_comes_with_numbered_sources_grounding_and_usage(api: TestClient, fake_llm) -> None:
    paper_id = add_paper(api)
    fake_llm.reply = "The authors propose a method [1] evaluated on benchmarks [2]."

    response = api.post(url(paper_id), json={"question": a_question(api, paper_id)})

    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == {
        "paper_id", "question", "answer", "status", "sources", "grounding", "model", "truncated",
        "passages_retrieved", "passages_omitted", "below_threshold", "notes", "usage",
    }  # fmt: skip
    assert body["status"] == "answered" and body["answer"] == fake_llm.reply and body["model"] == "fake-llm"
    assert body["grounding"] == {
        "checked": ["citations_refer_to_supplied_passages"],
        "cited_numbers": [1, 2], "invalid_citations": [], "uncited": False, "says_insufficient": False,
    }  # fmt: skip
    source = body["sources"][0]
    assert set(source) == {
        "number", "cited", "kind", "similarity", "chunk_index", "text", "section",
        "start_page", "start_offset", "end_page", "end_offset",
    }  # fmt: skip
    assert source["number"] == 1 and source["cited"] is True and source["kind"] == "abstract"
    assert set(body["usage"]) == {"input_tokens", "output_tokens", "latency_ms"}
    assert len(fake_llm.calls) == 1  # one LLM request per question


@pytest.mark.db
def test_an_unrelated_question_is_answered_without_the_model(api: TestClient, fake_llm) -> None:
    paper_id = add_paper(api)

    body = api.post(url(paper_id), json={"question": "Best pizza in Naples?"}).json()

    assert body["status"] == "no_relevant_passages" and body["model"] is None and body["sources"] == []
    assert fake_llm.calls == []


@pytest.mark.db
def test_a_paper_without_text_is_409_and_another_users_is_404(api: TestClient) -> None:
    scanned = add_paper(api, "Scanned", make_scanned_pdf())
    response = api.post(url(scanned), json={"question": "What is this about?"})
    assert response.status_code == 409 and "extracted" in response.json()["detail"]

    paper_id = add_paper(api)
    assert api.post(url(paper_id), json={"question": "What is this about?"}, headers=ALAN).status_code == 404
    assert api.post(url(str(uuid.uuid7())), json={"question": "What is this about?"}).status_code == 404


@pytest.mark.db
def test_a_rate_limit_reaches_the_client_as_429_with_retry_after(api: TestClient, fake_llm) -> None:
    paper_id = add_paper(api)
    fake_llm.error = LLMError("rate_limited", "Slow down.", retry_after=7)

    response = api.post(url(paper_id), json={"question": a_question(api, paper_id)})

    assert response.status_code == 429 and response.headers["retry-after"] == "7"
    assert response.json() == {"detail": "Slow down.", "code": "rate_limited"}


@pytest.mark.parametrize(
    "body",
    [{}, {"question": "  "}, {"question": "ab"}, {"question": "x" * 1001}, {"question": "What?", "top_k": 0},
     {"question": "What?", "top_k": 21}, {"question": "What?", "history": []}],
)  # fmt: skip
def test_invalid_questions_are_422(client: TestClient, body: dict) -> None:
    assert client.post(url(str(uuid.uuid7())), json=body).status_code == 422
