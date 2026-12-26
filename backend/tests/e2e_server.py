"""The API the browser tests talk to (frontend/e2e). Started by Playwright, not by hand:

    uv run python -m tests.e2e_server

The real application and a real PostgreSQL, with three things replaced, so a run spends no
quota, needs no internet and gives the same answers every time:

    the language model     FakeLLM: fixed replies
    the embedding model    WordEmbedder: texts that share words are close
    OpenAlex and arXiv     FakeSource: two invented records

It has a database of its own (`..._e2e_test` beside the one in DATABASE_URL), emptied at each
start, and stores files in a folder of the system's temporary ones. Nothing here can reach real data.
"""

import hashlib
import json
import math
import os
import re
import shutil
import tempfile
from pathlib import Path

from sqlalchemy.engine import make_url

from app.core.config import get_settings

PORT = 8001
WEB = "http://localhost:5174"
PASSWORD = "a password for tests"  # the same in frontend/e2e/accounts.ts

# One folder, emptied at each start: Playwright ends this process without letting it tidy up.
FILES = Path(tempfile.gettempdir()) / "axiom-e2e-files"

_url = make_url(get_settings().database_url.get_secret_value())
os.environ |= {  # before anything imports app.db.session; the environment outranks backend/.env
    "DATABASE_URL": _url.set(database=f"{_url.database}_e2e").render_as_string(hide_password=False),
    "CORS_ORIGINS": WEB,
    "STORAGE_DIR": str(FILES),
    "GEMINI_API_KEY": "",
    "OPENALEX_API_KEY": "",
    # The stand-in embedder's similarities are lower than the real model's.
    "SEARCH_MIN_SIMILARITY": "0.15",
    "QA_MIN_SIMILARITY": "0.1",
    "ANALYSIS_MIN_SIMILARITY": "-1",
    "CHUNK_SIZE_TOKENS": "60",
    "CHUNK_OVERLAP_TOKENS": "10",
}
get_settings.cache_clear()

# ruff: noqa: E402
from tests.database import prepare_test_database, use_test_database

use_test_database()

import uvicorn
from fastapi.testclient import TestClient
from sqlalchemy import select, text

from app.api.deps import get_discovery, get_embedder, get_llm, get_throttle
from app.db.session import engine, session_scope
from app.main import app
from app.models import User
from app.services import ai_usage, research_synthesis
from app.services.discovery import Discovery, TTLCache
from app.services.paper_comparison import DIMENSIONS
from app.services.throttle import Throttle
from tests.fakes import FakeEmbedder, FakeLLM, FakeSource, analysis_json, discovered, found, item, make_research_pdf

API = "/api/v1"
COMMON = set("a an and are as at be by for from how in is it its of on or that the this to was what which with does do".split())


class WordEmbedder(FakeEmbedder):
    """Counts words, each hashed to one of the vector's positions: shared words, similar vectors."""

    def embed(self, texts: list[str]) -> list[list[float]]:
        return [self.embed_query(t) for t in texts]

    def embed_query(self, text: str) -> list[float]:
        vector = [0.0] * self.dimension
        for word in re.findall(r"[a-z]{2,}", text.lower()):
            if word not in COMMON:
                vector[int(hashlib.sha256(word.encode()).hexdigest(), 16) % self.dimension] += 1
        norm = math.sqrt(sum(v * v for v in vector))
        return [v / norm for v in vector] if norm else [1.0] + [0.0] * (self.dimension - 1)


llm = FakeLLM("The paper evaluates its method on English text only [1].")
sources = {"openalex": FakeSource("openalex"), "arxiv": FakeSource("arxiv", frozenset({"relevance", "newest"}))}
sources["openalex"].records = [
    discovered(source_id="W1", title="Invented Study of Attention", abstract="An invented abstract.", authors=("Ada Lovelace",), publication_date="2021-05-04"),
    discovered(source_id="W2", title="Invented Survey of Retrieval"),
]


def install_stand_ins() -> None:
    embedder, throttle = WordEmbedder(), Throttle()
    discovery = Discovery(sources=sources, cache=TTLCache(600))
    app.dependency_overrides |= {
        get_llm: lambda: llm,
        get_embedder: lambda: embedder,
        get_discovery: lambda: discovery,
        get_throttle: lambda: throttle,
    }


def call(client: TestClient, method: str, path: str, **kwargs) -> dict:
    response = client.request(method, API + path, **kwargs)
    assert response.is_success, f"{method} {path}: {response.status_code} {response.text}"
    return response.json() if response.content else {}


def account(name: str, *, onboarded: bool = True) -> TestClient:
    client = TestClient(app, headers={"Origin": WEB})
    call(client, "POST", "/auth/signup", json={"email": f"{name}@example.org", "display_name": name.capitalize(), "password": PASSWORD})
    if onboarded:
        call(client, "PATCH", "/auth/me", json={"onboarding_completed": True})
    return client


def upload(client: TestClient, title: str, abstract: str, workspace: str, analyze: bool = True) -> str:
    pdf = make_research_pdf(title=title, abstract=abstract, body_pages=3, references=("[1] A. Author. A cited work. 2019.",))
    files = {"file": (f"{title}.pdf", pdf, "application/pdf")}
    paper = call(client, "POST", "/papers/upload", data={"workspace_id": workspace}, files=files)["id"]
    if analyze:
        llm.replies = [analysis_json(
            research_problem=found(item("Finding relevant passages in long documents is slow.")),
            methodology=found(item("Trains a model with attention over passages.")),
            datasets=found(item("Evaluated on an English corpus.", label="English corpus")),
            limitations=found(item("Only English text is evaluated."), item("Other languages may behave differently.", basis="inferred")),
        )]  # fmt: skip
        call(client, "POST", f"/papers/{paper}/analysis")
    return paper


def add_records(reader: TestClient) -> None:
    """A record of every kind: papers, analyses, a comparison, gaps, a synthesis, an experiment with runs."""
    workspace = call(reader, "POST", "/workspaces", json={"name": "Retrieval reading group", "description": "Which method finds passages best?"})["id"]
    papers = [
        upload(reader, "Sparse Retrieval with Inverted Indexes", "We study sparse retrieval, which matches words with an inverted index.", workspace),
        upload(reader, "Dense Retrieval with Learned Vectors", "We study dense retrieval, which compares learned vectors of passages.", workspace),
    ]
    upload(reader, "An Unread Paper about Tokenization", "We study how tokenization splits text into units.", workspace, analyze=False)

    both = "Paper A and Paper B both evaluate only English text."
    nothing = {"statements": [], "note": None}
    similarity = {"statements": [{"kind": "similarity", "text": both, "sources": ["A1", "B1"], "basis": "stated"}], "note": None}
    comparison = {d.key: nothing for d in DIMENSIONS} | {"limitations": similarity}
    gap = {
        "kind": "repeated_limitation", "title": "Only English is evaluated", "description": both, "rationale": both, "basis": "stated",
        "sources": ["A1", "B1"], "research_question": "Do the methods work in other languages?", "search_query": "multilingual retrieval",
    }  # fmt: skip
    synthesis = {key: [] for key, _, _ in research_synthesis.SECTIONS} | {"limitations": [{"text": both, "statements": ["C1", "G1"]}]}
    llm.replies = [json.dumps(comparison), json.dumps({"gaps": [gap]}), json.dumps(synthesis)]
    call(reader, "POST", "/research-workflows", json={"workspace_id": workspace, "paper_ids": papers})

    experiment = call(reader, "POST", "/experiments", json={
        "name": "Sparse against dense", "hypothesis": "Dense retrieval finds more relevant passages.",
        "metrics": [{"name": "recall", "goal": "higher"}], "workspace_id": workspace,
    })["id"]  # fmt: skip
    for name, recall in (("Sparse", 0.61), ("Dense", 0.74)):
        run = call(reader, "POST", f"/experiments/{experiment}/runs", json={"name": name, "parameters": [{"name": "top_k", "value": 10}]})["id"]
        call(reader, "PATCH", f"/experiments/{experiment}/runs/{run}", json={"status": "completed"})
        points = [{"step": s, "value": round(recall * s / 3, 3)} for s in (1, 2, 3)]
        call(reader, "PUT", f"/experiments/{experiment}/runs/{run}/metrics", json={"metrics": [{"name": "recall", "value": recall, "points": points}]})


def seed() -> None:
    add_records(account("reader"))  # looked at, never changed
    add_records(account("writer"))  # for tests that change things
    account("empty")
    # `limited` has a paper and no AI requests left.
    limited = account("limited")
    shelf = call(limited, "POST", "/workspaces", json={"name": "Limited"})["id"]
    upload(limited, "Sparse Retrieval with Inverted Indexes", "We study sparse retrieval with an inverted index.", shelf, analyze=False)
    with session_scope() as db:
        limited_id = db.scalar(select(User.id).where(User.email == "limited@example.org"))
        limit = get_settings().ai_daily_requests
        for _ in range(limit):
            ai_usage.reserve(db, limited_id, limit)
    llm.replies = []


def main() -> None:
    if not prepare_test_database():
        raise SystemExit("PostgreSQL isn't running. Start it from the repository root: .\\scripts\\db.ps1 start")
    name = engine.url.database or ""
    if not name.endswith("_e2e_test"):
        raise SystemExit(f"Refusing to empty {name!r}")
    with engine.begin() as connection:
        connection.execute(text("TRUNCATE users, execution_workers CASCADE"))
    shutil.rmtree(FILES, ignore_errors=True)
    install_stand_ins()
    seed()
    uvicorn.run(app, port=PORT, log_level="warning")


if __name__ == "__main__":
    main()
