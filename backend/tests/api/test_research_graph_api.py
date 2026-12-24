"""/api/v1/graph and /api/v1/papers/{id}/openalex: the graph derived from stored records,
workspace scope, linking to OpenAlex (FakeSource from db_client: no network).

Every test acts as its own user, so papers already in the dev user's Library don't count.
"""

import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_storage
from app.api.dev_identity import DEV_USER_HEADER
from app.core.config import get_settings
from app.main import app
from app.services.errors import SourceError
from app.storage import LocalFileStorage
from tests.fakes import analysis_json, found, item, make_research_pdf, work_links

URL = "/api/v1/graph"


@pytest.fixture
def api(db_client: TestClient, tmp_path: Path) -> Iterator[TestClient]:
    storage = LocalFileStorage(tmp_path / "storage")
    settings = get_settings().model_copy(update={"chunk_size_tokens": 60, "chunk_overlap_tokens": 10, "analysis_min_similarity": -1.0})
    app.dependency_overrides[get_storage] = lambda: storage
    app.dependency_overrides[get_settings] = lambda: settings
    db_client.headers[DEV_USER_HEADER] = f"graph-{uuid.uuid4().hex[:8]}@example.org"
    yield db_client


def add_paper(client: TestClient, title: str, *, references: tuple[str, ...] = (), **fields) -> str:
    pdf = make_research_pdf(title=title, body_pages=1, references=references)
    response = client.post("/api/v1/papers/upload", files={"file": (f"{title}.pdf", pdf, "application/pdf")})
    assert response.status_code == 201, response.text
    paper_id = response.json()["id"]
    if fields:
        assert client.patch(f"/api/v1/papers/{paper_id}", json=fields).status_code == 200
    return paper_id


def nodes_by_id(body: dict) -> dict[str, dict]:
    return {node["id"]: node for node in body["nodes"]}


@pytest.mark.db
def test_an_empty_library_is_an_empty_graph(api: TestClient) -> None:
    body = api.get(URL).json()
    assert body == {"nodes": [], "edges": [], "papers_in_scope": 0, "truncated": False, "max_papers": 500, "workspace": None}


@pytest.mark.db
def test_the_graph_from_analyses_pdfs_and_openalex(api: TestClient, fake_llm, fake_discovery) -> None:
    attention = add_paper(api, "Attention Is All You Need", arxiv_id="1706.03762", authors=["Ashish Vaswani", "Noam Shazeer"])
    bert = add_paper(
        api, "BERT Pre-training of Deep Bidirectional Transformers",
        references=("[1] Ashish Vaswani and Noam Shazeer. Attention is all you need. In NeurIPS, 2017.",),
        authors=["Jacob Devlin"],
    )  # fmt: skip
    fake_llm.reply = analysis_json(
        methodology=found(item("BERT is a multi-layer bidirectional Transformer encoder.", sources=[1], label="Transformer")),
        datasets=found(item("Made-up data.", sources=[99], label="Ghost")),  # cites no passage: unsupported
    )
    assert api.post(f"/api/v1/papers/{bert}/analysis").status_code == 200
    openalex = fake_discovery.sources["openalex"]
    openalex.links["doi:10.48550/arxiv.1706.03762"] = work_links(
        "W2626778328", topics=[("T10181", "Natural Language Processing Techniques", 0.78)],
        keywords=[("attention-mechanism", "attention mechanism", 0.89)],
    )  # fmt: skip

    linked = api.post(f"/api/v1/papers/{attention}/openalex")
    no_id = api.post(f"/api/v1/papers/{bert}/openalex")

    assert linked.status_code == 200, linked.text
    assert linked.json() | {"fetched_at": None} == {
        "paper_id": attention, "status": "found", "work_id": "W2626778328", "matched_by": "arxiv_doi", "title": "A work",
        "topics": 1, "keywords": 1, "references": 0, "fetched_at": None,
    }  # fmt: skip
    assert no_id.status_code == 409 and "no DOI, arXiv id or OpenAlex id" in no_id.json()["detail"]
    assert openalex.link_lookups == ["doi:10.48550/arxiv.1706.03762"]

    body = api.get(URL).json()
    nodes = nodes_by_id(body)
    a, b = f"paper:{attention}", f"paper:{bert}"
    assert {(e["kind"], e["source"], e["target"]) for e in body["edges"]} == {
        ("wrote", "author:ashish vaswani", a), ("wrote", "author:noam shazeer", a), ("wrote", "author:jacob devlin", b),
        ("uses", b, "method:transformer"),
        ("topic", a, "topic:T10181"), ("concept", a, "concept:attention-mechanism"),
        ("cites", b, a),  # BERT's reference list names the title
    }  # fmt: skip
    cites = next(e for e in body["edges"] if e["kind"] == "cites")
    assert cites["evidence"][0]["source"] == "pdf" and cites["evidence"][0]["matched"] == "title"
    assert cites["evidence"][0]["pages"] == ["p. 2"]  # the references page
    assert "Ghost" not in {n["label"] for n in body["nodes"]}
    assert nodes[a]["paper"]["openalex"]["status"] == "found" and nodes[a]["papers"] == 1
    assert nodes[b]["paper"]["openalex"] == {
        "status": "no_identifier", "work_id": None, "matched_by": None, "title": None, "references": None, "fetched_at": None,
    }  # fmt: skip
    assert nodes[b]["paper"]["analyzed"] is True and nodes[b]["paper"]["reference_list"] is True
    assert nodes[a]["paper"]["analyzed"] is False and nodes[a]["paper"]["reference_list"] is False


@pytest.mark.db
def test_not_found_is_recorded_and_a_failure_keeps_the_earlier_record(api: TestClient, fake_discovery) -> None:
    paper = add_paper(api, "An Unindexed Report", doi="10.1000/report")
    openalex = fake_discovery.sources["openalex"]

    first = api.post(f"/api/v1/papers/{paper}/openalex")
    assert first.json()["status"] == "not_found" and openalex.link_lookups == ["doi:10.1000/report"]

    openalex.links["doi:10.1000/report"] = work_links("W1")
    assert api.post(f"/api/v1/papers/{paper}/openalex").json()["status"] == "found"

    openalex.error = SourceError("rate_limited", "OpenAlex is limiting requests.", retry_after=3)
    failed = api.post(f"/api/v1/papers/{paper}/openalex")
    assert failed.status_code == 429 and failed.headers["retry-after"] == "3"
    openalex.error = None
    node = nodes_by_id(api.get(URL).json())[f"paper:{paper}"]
    assert node["paper"]["openalex"]["status"] == "found" and node["paper"]["openalex"]["work_id"] == "W1"


@pytest.mark.db
def test_workspace_scope(api: TestClient) -> None:
    inside = add_paper(api, "Inside the Workspace")
    add_paper(api, "Outside the Workspace")
    workspace = api.post("/api/v1/workspaces", json={"name": "Attention"}).json()
    assert api.put(f"/api/v1/papers/{inside}/workspaces/{workspace['id']}").status_code in (200, 204)

    body = api.get(URL, params={"workspace_id": workspace["id"]}).json()

    assert [n["label"] for n in body["nodes"] if n["kind"] == "paper"] == ["Inside the Workspace"]
    assert body["workspace"] == {"id": workspace["id"], "name": "Attention"} and body["papers_in_scope"] == 1


@pytest.mark.db
def test_other_users_records_are_not_found(api: TestClient) -> None:
    paper = add_paper(api, "Mine")
    workspace = api.post("/api/v1/workspaces", json={"name": "Mine"}).json()
    other = {DEV_USER_HEADER: "someone-else@example.org"}

    assert api.post(f"/api/v1/papers/{paper}/openalex", headers=other).status_code == 404
    assert api.get(URL, params={"workspace_id": workspace["id"]}, headers=other).status_code == 404
    assert api.get(URL, headers=other).json()["nodes"] == []
