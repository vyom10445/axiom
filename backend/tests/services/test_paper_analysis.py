"""paper_analysis: retrieval per aspect, one structured LLM request, Pydantic validation,
evidence statuses, storage and staleness. FakeLLM returns JSON we write; the model's
real behaviour was checked live (docs/ARCHITECTURE.md §6.14)."""

import io
import json
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Paper, PaperAnalysis, PaperFile
from app.services import paper_analysis, paper_embedding, paper_processing
from app.services import papers as paper_service
from app.services import users as user_service
from app.services.chunking import ChunkingConfig
from app.services.errors import ConflictError, LLMError, NotFoundError
from app.services.paper_analysis import ASPECTS
from app.storage import LocalFileStorage
from tests.fakes import FakeEmbedder, FakeLLM, make_research_pdf

SMALL_CHUNKS = ChunkingConfig(chunk_size=40, overlap=8, min_tokens=5)
SETTINGS = {"top_k_per_aspect": 3, "min_similarity": -1.0, "max_context_chars": 40_000}  # -1: FakeEmbedder scores ≈ 0


def empty_sections(**sections) -> dict:
    """A ModelAnalysis as JSON: every aspect empty unless given."""
    return {a.key: sections.get(a.key, {"items": [], "not_found": None}) for a in ASPECTS}


def item(text, sources, basis="stated", label=None) -> dict:
    return {"text": text, "label": label, "sources": sources, "basis": basis}


@pytest.fixture
def storage(tmp_path: Path) -> LocalFileStorage:
    return LocalFileStorage(tmp_path / "storage")


@pytest.fixture
def scope(db_session: Session):
    @contextmanager
    def session_scope() -> Iterator[Session]:
        yield db_session

    return session_scope


@pytest.fixture
def owner_id(db_session: Session) -> uuid.UUID:
    return user_service.ensure_user(db_session, "ada@example.org", "ada").id


@pytest.fixture
def embedder() -> FakeEmbedder:
    return FakeEmbedder()


@pytest.fixture
def add_paper(db_session: Session, scope, storage, owner_id, embedder):
    def _add(title: str = "A Paper", *, embed: bool = True, owner: uuid.UUID | None = None) -> Paper:
        paper = paper_service.upload_pdf(
            db_session, storage, owner or owner_id,
            source=io.BytesIO(make_research_pdf(title=title, body_pages=3)),
            filename=f"{title}.pdf", content_type="application/pdf", max_bytes=10 * 1024 * 1024,
        )  # fmt: skip
        paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS)
        if embed:
            paper_embedding.run_embedding(scope, embedder, paper.file.id)
        db_session.expire_all()
        return db_session.get(Paper, paper.id)

    return _add


def analyze(db, embedder, llm, owner_id, paper, **overrides):
    return paper_analysis.analyze_paper(db, embedder, llm, owner_id, paper.id, **(SETTINGS | overrides))


def section(analysis: PaperAnalysis, key: str) -> dict:
    return next(s for s in analysis.result["sections"] if s["key"] == key)


# --- the request -------------------------------------------------------------------------------


@pytest.mark.db
def test_one_structured_request_with_this_papers_passages_in_document_order(db_session, embedder, owner_id, add_paper) -> None:
    paper, other = add_paper("Target Paper"), add_paper("Other Paper")
    llm = FakeLLM(json.dumps(empty_sections()))

    analysis = analyze(db_session, embedder, llm, owner_id, paper)

    assert len(llm.calls) == 1  # ten aspects, one LLM request
    call = llm.calls[0]
    assert call["system"] == paper_analysis.SYSTEM_RULES
    assert call["response_schema"] == paper_analysis.response_schema()
    assert "Target Paper" in call["prompt"]
    indexes = [p["chunk_index"] for p in analysis.passages]
    assert indexes == sorted(indexes) and len(set(indexes)) == len(indexes)  # document order, no duplicates
    assert [p["number"] for p in analysis.passages] == list(range(1, len(indexes) + 1))
    assert len(call["context"]) == len(analysis.passages)
    assert all(p["text"] in sent for p, sent in zip(analysis.passages, call["context"], strict=True))
    other_ids = {other.file.id}
    assert analysis.paper_file_id not in other_ids and analysis.paper_id == paper.id


@pytest.mark.db
def test_with_nothing_retrieved_the_abstract_is_still_analyzed(db_session, embedder, owner_id, add_paper) -> None:
    paper = add_paper()

    analysis = analyze(db_session, embedder, FakeLLM(json.dumps(empty_sections())), owner_id, paper, min_similarity=0.99)

    assert {p["kind"] for p in analysis.passages} == {"abstract"}  # the test paper has no Conclusion
    assert "Abstract" in analysis.passages[0]["text"] or analysis.passages[0]["chunk_index"] == 0


def test_the_schema_for_the_provider_is_plain_json_schema() -> None:
    schema = paper_analysis.response_schema()
    text = json.dumps(schema)
    assert "$ref" not in text and "$defs" not in text and '"title"' not in text
    assert not any(k in text for k in ("maxLength", "minLength", "maxItems"))  # Gemini: "too many states"
    with pytest.raises(ValueError):  # ... but Pydantic still enforces them
        paper_analysis.ExtractedItem(text="x" * 5000, label=None, sources=[1], basis="stated")
    assert schema["required"] == [a.key for a in ASPECTS]
    item_schema = schema["properties"]["datasets"]["properties"]["items"]["items"]
    assert item_schema["properties"]["label"]["type"] == ["string", "null"]
    assert item_schema["properties"]["basis"]["enum"] == ["stated", "inferred"]
    assert schema["properties"]["datasets"]["description"].startswith("Datasets")


def test_a_field_named_like_a_dropped_keyword_is_kept() -> None:
    # Found live (Session 4.2): a gap's `title` field was dropped with the "title" keywords
    # while `required` still listed it, and Gemini refused the schema (400).
    from pydantic import BaseModel, Field

    class Named(BaseModel):
        title: str = Field(max_length=10, description="A field called title")
        default: int | None = None

    schema = paper_analysis.plain_schema(Named)
    assert set(schema["properties"]) == {"title", "default"} and set(schema["required"]) == {"title"}
    assert schema["properties"]["title"] == {"description": "A field called title", "type": "string"}
    assert schema["properties"]["default"] == {"type": ["integer", "null"]}  # its own default keyword is dropped


# --- evidence statuses -------------------------------------------------------------------------


@pytest.mark.db
def test_items_get_their_evidence_status(db_session, embedder, owner_id, add_paper) -> None:
    paper = add_paper()
    llm = FakeLLM(json.dumps(empty_sections(
        contributions={"not_found": None, "items": [
            item("A method for navigating paper collections.", [1, 1]),
            item("It probably generalizes to books.", [2], basis="inferred"),
            item("It is the best method ever.", []),
            item("It cites a passage that doesn't exist.", [99]),
        ]},
        key_findings={"not_found": None, "items": [item("Accuracy rises to 97.3%.", [1])]},
        limitations={"not_found": None, "items": [item("Unspecified weaknesses.", [42])]},
        future_directions={"items": [], "not_found": "The passages do not mention future work."},
    )))  # fmt: skip

    analysis = analyze(db_session, embedder, llm, owner_id, paper)

    stated, inferred, uncited, fabricated = section(analysis, "contributions")["items"]
    assert (stated["status"], stated["sources"]) == ("stated", [1])  # duplicates dropped
    assert inferred["status"] == "inferred"
    assert uncited["status"] == "unsupported" and uncited["sources"] == []
    assert fabricated["status"] == "unsupported" and fabricated["invalid_sources"] == [99]
    assert section(analysis, "contributions")["status"] == "found"
    assert section(analysis, "key_findings")["items"][0]["unmatched_numbers"] == ["97.3"]  # not in passage 1
    limitations = section(analysis, "limitations")
    assert limitations["status"] == "unsupported" and limitations["not_found"] == "Not found in the passages analyzed."
    future = section(analysis, "future_directions")
    assert future["status"] == "not_found" and future["not_found"] == "The passages do not mention future work."
    assert section(analysis, "datasets") == {
        "key": "datasets", "title": "Datasets", "status": "not_found", "not_found": "Not found in the passages analyzed.", "items": [],
    }  # fmt: skip
    coverage = analysis.result["coverage"]
    assert coverage["passages_analyzed"] == len(analysis.passages) and coverage["paper_chunks"] >= coverage["passages_analyzed"]


# --- invalid output: nothing stored ------------------------------------------------------------


@pytest.mark.db
@pytest.mark.parametrize(
    ("reply", "truncated", "message"),
    [
        ("This paper is about navigation.", False, "didn't match the expected structure"),  # not JSON
        (json.dumps({"research_problem": {"items": [], "not_found": None}}), False, "didn't match"),  # sections missing
        (json.dumps(empty_sections(datasets={"items": [item("X", [1], basis="guessed")], "not_found": None})), False, "didn't match"),
        (json.dumps(empty_sections()), True, "cut off"),
    ],
)  # fmt: skip
def test_output_that_isnt_the_schema_is_rejected_and_the_previous_analysis_kept(
    db_session, embedder, owner_id, add_paper, reply, truncated, message
) -> None:
    paper = add_paper()
    first = analyze(db_session, embedder, FakeLLM(json.dumps(empty_sections())), owner_id, paper)
    generated = first.generated_at

    with pytest.raises(LLMError, match=message) as raised:
        analyze(db_session, embedder, FakeLLM(reply, truncated=truncated), owner_id, paper)

    assert raised.value.code == "bad_response"
    db_session.expire_all()
    kept = db_session.scalars(select(PaperAnalysis).where(PaperAnalysis.paper_id == paper.id)).one()
    assert kept.generated_at == generated


# --- storage and staleness ---------------------------------------------------------------------


@pytest.mark.db
def test_analyzing_again_replaces_the_stored_analysis(db_session, embedder, owner_id, add_paper) -> None:
    paper = add_paper()
    first = analyze(db_session, embedder, FakeLLM(json.dumps(empty_sections())), owner_id, paper)
    second = analyze(db_session, embedder, FakeLLM(json.dumps(empty_sections(
        datasets={"items": [item("A corpus of papers.", [1], label="Paper corpus")], "not_found": None}
    ))), owner_id, paper)  # fmt: skip

    assert second.id == first.id
    assert db_session.scalar(select(func.count()).select_from(PaperAnalysis).where(PaperAnalysis.paper_id == paper.id)) == 1
    stored, stale = paper_analysis.get_analysis(db_session, owner_id, paper.id)
    assert stale is None and section(stored, "datasets")["items"][0]["label"] == "Paper corpus"
    assert stored.model == "fake-llm" and stored.analyzer_version == paper_analysis.ANALYZER_VERSION


@pytest.mark.db
def test_an_analysis_goes_stale_when_the_paper_is_reprocessed_or_the_analyzer_changes(
    db_session, embedder, owner_id, add_paper, monkeypatch
) -> None:
    paper = add_paper()
    analyze(db_session, embedder, FakeLLM(json.dumps(empty_sections())), owner_id, paper)
    assert paper_analysis.get_analysis(db_session, owner_id, paper.id)[1] is None

    file = db_session.scalars(select(PaperFile).where(PaperFile.paper_id == paper.id)).one()
    file.processed_at = datetime.now(UTC) + timedelta(seconds=5)
    db_session.flush()
    assert paper_analysis.get_analysis(db_session, owner_id, paper.id)[1] == "reprocessed"

    monkeypatch.setattr(paper_analysis, "ANALYZER_VERSION", paper_analysis.ANALYZER_VERSION + 1)
    assert paper_analysis.get_analysis(db_session, owner_id, paper.id)[1] == "analyzer_changed"


@pytest.mark.db
def test_not_ready_is_a_conflict_another_users_paper_is_not_found_and_none_yet_is_none(
    db_session, embedder, owner_id, add_paper
) -> None:
    pending = add_paper("Pending", embed=False)
    llm = FakeLLM(json.dumps(empty_sections()))
    with pytest.raises(ConflictError, match="still being prepared"):
        analyze(db_session, embedder, llm, owner_id, pending)
    assert llm.calls == []  # no quota spent on a paper that isn't ready

    alan = user_service.ensure_user(db_session, "alan@example.org", "alan").id
    theirs = add_paper("Theirs", owner=alan)
    with pytest.raises(NotFoundError):
        analyze(db_session, embedder, llm, owner_id, theirs)
    with pytest.raises(NotFoundError):
        paper_analysis.get_analysis(db_session, owner_id, theirs.id)
    assert paper_analysis.get_analysis(db_session, owner_id, pending.id) == (None, None)


@pytest.mark.db
def test_model_failures_propagate_and_store_nothing(db_session, embedder, owner_id, add_paper) -> None:
    paper = add_paper()
    with pytest.raises(LLMError) as raised:
        analyze(db_session, embedder, FakeLLM(error=LLMError("quota_exhausted", "Daily quota used up.", retry_after=60)), owner_id, paper)
    assert raised.value.code == "quota_exhausted"
    assert paper_analysis.get_analysis(db_session, owner_id, paper.id) == (None, None)
