"""/api/v1/discovery: search contract, validation, source errors, saving. Sources are fakes
(`fake_discovery`, via db_client); a PDF download is replaced by monkeypatch. No network."""

import io
import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_storage
from app.main import app
from app.services import discovery as discovery_service
from app.services.discovery import Discovery
from app.services.errors import SourceError
from app.storage import LocalFileStorage
from tests.fakes import discovered, make_research_pdf

pytestmark = pytest.mark.db


@pytest.fixture
def api(db_client: TestClient, tmp_path: Path) -> Iterator[TestClient]:
    storage = LocalFileStorage(tmp_path / "storage")
    app.dependency_overrides[get_storage] = lambda: storage
    yield db_client


def test_search_contract(api: TestClient, fake_discovery: Discovery) -> None:
    source = fake_discovery.sources["openalex"]
    source.records = [
        discovered(source_id=f"W{i}", title=f"Paper {i}", authors=("A. Author",), doi=f"10.1000/{i}") for i in range(1, 31)
    ]
    source.total = 4_370_131
    source.skipped = 1
    response = api.get("/api/v1/discovery/search", params={"q": "attention", "mode": "title", "sort": "most_cited", "per_page": 10, "page": 2})
    assert response.status_code == 200, response.text
    body = response.json()
    assert {k: body[k] for k in ("source", "mode", "query", "sort", "page", "per_page", "total", "reachable", "has_more", "skipped", "cached")} == {
        "source": "openalex",
        "mode": "title",
        "query": "attention",
        "sort": "most_cited",
        "page": 2,
        "per_page": 10,
        "total": 4_370_131,
        "reachable": 1000,  # paging stops at the first 1000
        "has_more": True,
        "skipped": 1,
        "cached": False,
    }
    first = body["results"][0]
    assert first["source_id"] == "W11" and first["title"] == "Paper 11"
    assert first["abstract"] is None and first["pdf_url"] is None  # the record didn't have them
    assert first["library_paper_id"] is None
    query = source.searches[0]
    assert (query.text, query.mode, query.sort, query.page, query.per_page) == ("attention", "title", "most_cited", 2, 10)
    # The same request again comes from the cache.
    again = api.get("/api/v1/discovery/search", params={"q": "attention", "mode": "title", "sort": "most_cited", "per_page": 10, "page": 2})
    assert again.json()["cached"] is True and len(source.searches) == 1


@pytest.mark.parametrize(
    "params",
    [
        {"q": ""},
        {"q": "   "},
        {"q": "?!…"},
        {"q": "x" * 301},
        {"q": "x", "source": "scholar"},
        {"q": "x", "mode": "venue"},
        {"q": "x", "source": "arxiv", "sort": "most_cited"},  # arXiv has no citation counts
        {"q": "x", "per_page": 51},
        {"q": "x", "page": 0},
        {"q": "x", "page": 21, "per_page": 50},  # beyond the first 1000 results
    ],
)
def test_search_validation(api: TestClient, fake_discovery: Discovery, params: dict) -> None:
    assert api.get("/api/v1/discovery/search", params=params).status_code == 422
    assert fake_discovery.sources["openalex"].searches == [] and fake_discovery.sources["arxiv"].searches == []


@pytest.mark.parametrize(
    ("error", "status", "retry_after"),
    [
        (SourceError("quota_exhausted", "budget used up", retry_after=7200.4), 429, "7201"),
        (SourceError("rate_limited", "slow down", retry_after=3), 429, "3"),
        (SourceError("unavailable", "down"), 503, None),
        (SourceError("timeout", "slow"), 504, None),
        (SourceError("bad_response", "garbled"), 502, None),
    ],
)
def test_source_failures(api: TestClient, fake_discovery: Discovery, error: SourceError, status: int, retry_after: str | None) -> None:
    fake_discovery.sources["arxiv"].error = error
    response = api.get("/api/v1/discovery/search", params={"q": "x", "source": "arxiv"})
    assert response.status_code == status
    assert response.json() == {"detail": error.message, "code": error.code}
    assert response.headers.get("retry-after") == retry_after


def test_save_without_a_pdf_and_the_library_match(api: TestClient, fake_discovery: Discovery) -> None:
    source = fake_discovery.sources["openalex"]
    source.records = [discovered(source_id="W77", title="Saved From OpenAlex", authors=("Grace Hopper",), doi="10.1000/77", publication_year=2020)]
    api.get("/api/v1/discovery/search", params={"q": "saved"})

    response = api.post("/api/v1/discovery/papers", json={"source": "openalex", "source_id": "W77"})
    assert response.status_code == 201, response.text
    body = response.json()
    assert (body["pdf_status"], body["pdf_detail"]) == ("not_requested", None)
    paper = body["paper"]
    assert (paper["title"], paper["authors"], paper["doi"], paper["openalex_id"], paper["file"]) == (
        "Saved From OpenAlex",
        ["Grace Hopper"],
        "10.1000/77",
        "W77",
        None,
    )
    assert paper["metadata_sources"]["title"] == "openalex"
    assert response.headers["location"].endswith(f"/api/v1/papers/{paper['id']}")
    assert source.lookups == []  # the record came from the search's cache

    # It's a Library paper like any other, and the next search says so.
    assert api.get(f"/api/v1/papers/{paper['id']}").status_code == 200
    fake_discovery.cache.clear()
    result = api.get("/api/v1/discovery/search", params={"q": "saved"}).json()["results"][0]
    assert result["library_paper_id"] == paper["id"]

    again = api.post("/api/v1/discovery/papers", json={"source": "openalex", "source_id": "W77"})
    assert again.status_code == 409
    assert "already in your Library as 'Saved From OpenAlex'" in again.json()["detail"]


def test_save_with_the_pdf_runs_the_processing(api: TestClient, fake_discovery: Discovery, monkeypatch: pytest.MonkeyPatch) -> None:
    fake_discovery.sources["arxiv"].records = [
        discovered("arxiv", "2101.00001", "Saved From arXiv", pdf_url="https://arxiv.org/pdf/2101.00001")
    ]
    fetched: list[str] = []

    def fake_download(url: str, max_bytes: int):
        fetched.append(url)
        return io.BytesIO(make_research_pdf(title="Saved From arXiv"))

    monkeypatch.setattr(discovery_service, "download_pdf", fake_download)
    response = api.post("/api/v1/discovery/papers", json={"source": "arxiv", "source_id": "2101.00001", "include_pdf": True})
    assert response.status_code == 201, response.text
    assert response.json()["pdf_status"] == "saved" and fetched == ["https://arxiv.org/pdf/2101.00001"]
    assert fake_discovery.sources["arxiv"].lookups == ["2101.00001"]  # not cached: looked up by id
    paper_id = response.json()["paper"]["id"]
    # TestClient ran the background tasks: extraction, then embeddings.
    file = api.get(f"/api/v1/papers/{paper_id}").json()["file"]
    assert (file["processing_status"], file["embedding_status"]) == ("completed", "completed")
    assert file["original_filename"] == "2101.00001.pdf"


@pytest.mark.parametrize(
    ("body", "status"),
    [
        ({"source": "openalex", "source_id": "W404"}, 404),
        ({"source": "openalex", "source_id": "../etc/passwd x"}, 422),
        ({"source": "openalex"}, 422),
        ({"source": "openalex", "source_id": "W1", "title": "A title from the client"}, 201),  # extra fields are ignored
    ],
)
def test_save_validation(api: TestClient, fake_discovery: Discovery, body: dict, status: int) -> None:
    fake_discovery.sources["openalex"].records = [discovered(source_id="W1", title="The source's title")]
    response = api.post("/api/v1/discovery/papers", json=body)
    assert response.status_code == status, response.text
    if status == 201:
        assert response.json()["paper"]["title"] == "The source's title"  # never the client's


def test_save_into_an_unknown_workspace(api: TestClient, fake_discovery: Discovery) -> None:
    fake_discovery.sources["openalex"].records = [discovered(source_id="W1")]
    response = api.post("/api/v1/discovery/papers", json={"source": "openalex", "source_id": "W1", "workspace_id": str(uuid.uuid4())})
    assert response.status_code == 404
