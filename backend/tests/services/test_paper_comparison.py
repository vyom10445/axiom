"""paper_comparison: built from stored analyses, one structured LLM request, statement
validation (evidence from ≥ 2 papers, named papers cited, missing information is not a
difference), storage and staleness. FakeLLM returns JSON we write; the model's real
behaviour was checked live (docs/ARCHITECTURE.md §6.15)."""

import io
import json
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Paper, PaperComparison, paper_comparison_papers
from app.services import paper_analysis, paper_comparison, paper_embedding, paper_processing
from app.services import papers as paper_service
from app.services import users as user_service
from app.services.chunking import ChunkingConfig
from app.services.errors import ConflictError, LLMError, NotFoundError
from app.services.paper_analysis import ASPECTS
from app.services.paper_comparison import DIMENSIONS
from app.storage import LocalFileStorage
from tests.fakes import FakeEmbedder, FakeLLM, make_research_pdf

SMALL_CHUNKS = ChunkingConfig(chunk_size=40, overlap=8, min_tokens=5)
ANALYSIS = {"top_k_per_aspect": 3, "min_similarity": -1.0, "max_context_chars": 40_000}
BUDGET = 60_000


def analysis_json(**sections) -> str:
    return json.dumps({a.key: sections.get(a.key, {"items": [], "not_found": None}) for a in ASPECTS})


def found(*items) -> dict:
    return {"items": list(items), "not_found": None}


def item(text, sources=(1, 2), basis="stated", label=None) -> dict:
    """Cites passages 1–2: the title chunk and the abstract (where it falls depends on the title's length)."""
    return {"text": text, "label": label, "sources": list(sources), "basis": basis}


def comparison_json(**dimensions) -> str:
    return json.dumps({d.key: dimensions.get(d.key, {"statements": [], "note": None}) for d in DIMENSIONS})


def statement(text, sources, kind="similarity", basis="stated") -> dict:
    return {"kind": kind, "text": text, "sources": list(sources), "basis": basis}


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
def analyzed(db_session: Session, scope, storage, owner_id, embedder):
    """A paper whose abstract (passage 1) is `abstract`, analyzed with the given sections."""

    def _add(title: str, abstract: str, *, owner: uuid.UUID | None = None, **sections) -> Paper:
        owner = owner or owner_id
        paper = paper_service.upload_pdf(
            db_session, storage, owner,
            source=io.BytesIO(make_research_pdf(title=title, abstract=abstract, body_pages=2)),
            filename=f"{title}.pdf", content_type="application/pdf", max_bytes=10 * 1024 * 1024,
        )  # fmt: skip
        paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS)
        paper_embedding.run_embedding(scope, embedder, paper.file.id)
        db_session.expire_all()
        paper_analysis.analyze_paper(db_session, embedder, FakeLLM(analysis_json(**sections)), owner, paper.id, **ANALYSIS)
        return db_session.get(Paper, paper.id)

    return _add


@pytest.fixture
def two(analyzed):
    """Two papers with datasets and results found; limitations found only in A."""
    a = analyzed(
        "Sparse Retrieval", "We evaluate on CorpusX and reach 91.5 accuracy.",
        datasets=found(item("Evaluated on CorpusX.", label="CorpusX")),
        key_findings=found(item("Reaches 91.5 accuracy on CorpusX.")),
        limitations=found(item("Only English text.")),
        objectives=found(item("Make retrieval cheaper.", basis="inferred"), item("Uncited claim.", sources=[99])),
    )  # fmt: skip
    b = analyzed(
        "Dense Retrieval", "We evaluate on CorpusX and reach 88.2 accuracy.",
        datasets=found(item("Evaluated on CorpusX.", label="CorpusX")),
        key_findings=found(item("Reaches 88.2 accuracy on CorpusX.")),
    )  # fmt: skip
    return a, b


def compare(db, llm, owner_id, papers, **kw):
    return paper_comparison.compare_papers(db, llm, owner_id, [p.id for p in papers], max_context_chars=kw.get("budget", BUDGET))


def owned(db: Session, owner_id: uuid.UUID) -> int:
    """The test user's comparisons (other users' rows may exist in a development database)."""
    return db.scalar(select(func.count()).select_from(PaperComparison).where(PaperComparison.owner_id == owner_id))


def dim(comparison: PaperComparison, key: str) -> dict:
    return next(d for d in comparison.result["dimensions"] if d["key"] == key)


# --- built from the analyses -----------------------------------------------------------------


@pytest.mark.db
def test_one_request_built_from_the_stored_analyses(db_session, owner_id, two) -> None:
    a, b = two
    llm = FakeLLM(comparison_json())

    comparison = compare(db_session, llm, owner_id, [b, a])  # the order given letters them

    assert len(llm.calls) == 1  # eight dimensions, one request, no retrieval or re-analysis
    call = llm.calls[0]
    assert call["system"] == paper_comparison.SYSTEM_RULES
    assert call["response_schema"] == paper_comparison.response_schema()
    paper_b, paper_a = call["context"][0], call["context"][1]  # Paper A is `b` here
    assert paper_b.startswith('Paper A: "Dense Retrieval"') and paper_a.startswith('Paper B: "Sparse Retrieval"')
    assert "Datasets:\n- CorpusX: Evaluated on CorpusX. [A1, A2]" in paper_b
    assert "Limitations: NOT FOUND in the passages analyzed." in paper_b  # missing, said by the analysis
    assert "Make retrieval cheaper. (an interpretation, not stated) [B1, B2]" in paper_a
    assert "Uncited claim" not in paper_a  # unsupported analysis items are not evidence
    passages = call["context"][2:]
    assert len(passages) == 4  # only the passages the analyses cite: 1 and 2 of each
    snapshots = [(letter, p) for letter in "AB" for p in comparison.passages[letter]]
    for sent, (letter, snapshot) in zip(passages, snapshots, strict=True):
        assert sent.startswith(f"Passage {letter}{snapshot['number']} (Paper {letter}, page 1")
        assert sent.endswith(f":\n{snapshot['text']}")

    assert [p["letter"] for p in comparison.result["papers"]] == ["A", "B"]
    assert [p["paper_id"] for p in comparison.result["papers"]] == [str(b.id), str(a.id)]
    assert [d["key"] for d in comparison.result["dimensions"]] == [d.key for d in DIMENSIONS]
    limitations = dim(comparison, "limitations")
    assert [c["status"] for c in limitations["cells"]] == ["not_found", "found"]
    assert limitations["comparable"] is False and dim(comparison, "datasets")["comparable"] is True
    objectives = dim(comparison, "objectives")["cells"][1]
    assert [i["text"] for i in objectives["items"]] == ["Make retrieval cheaper."]  # supported only
    links = db_session.execute(
        select(paper_comparison_papers.c.paper_id, paper_comparison_papers.c.position).where(paper_comparison_papers.c.comparison_id == comparison.id)
    ).all()
    assert sorted(links, key=lambda r: r.position) == [(b.id, 0), (a.id, 1)]


# --- statement validation --------------------------------------------------------------------


@pytest.mark.db
def test_statements_need_evidence_from_every_paper_they_compare(db_session, owner_id, two, analyzed) -> None:
    a, b = two
    c = analyzed("Hybrid Retrieval", "We evaluate on CorpusY.", datasets=found(item("Evaluated on CorpusY.", label="CorpusY")))
    llm = FakeLLM(comparison_json(
        datasets={"note": None, "statements": [
            statement("Paper A and Paper B both use CorpusX.", ["A1", "[B1]", "A1"]),
            statement("Paper A and Paper C use different corpora.", ["A1", "C1"], kind="difference", basis="inferred"),
            statement("Paper A uses CorpusX.", ["A1"]),
            statement("Paper A and Paper B share data.", ["A9", "D1", "B99"]),
            statement("Paper A and Paper B use CorpusX, unlike Paper C.", ["A1", "B1"], kind="difference"),
        ]},
        results={"note": "ignored: there are statements", "statements": [
            statement("Paper A reaches 91.5 and Paper B 88.2 accuracy on CorpusX.", ["A1", "A2", "B1", "B2"], kind="conflict"),
            statement("Paper A reaches 97.3 accuracy, more than Paper B.", ["A1", "A2", "B1", "B2"], kind="difference"),
        ]},
        limitations={"note": None, "statements": [
            statement("Paper A notes English-only text, while Paper B reports no limitation.", ["A1", "B1"], kind="difference"),
        ]},
    ))  # fmt: skip

    comparison = compare(db_session, llm, owner_id, [a, b, c])
    same, different, one_sided, invalid, uncited = dim(comparison, "datasets")["statements"]

    assert same["status"] == "stated" and same["problems"] == []
    assert same["sources"] == [{"letter": "A", "number": 1}, {"letter": "B", "number": 1}]  # "[B1]" read, duplicate dropped
    assert same["papers"] == ["A", "B"]
    assert different["status"] == "inferred"
    assert one_sided["status"] == "unsupported" and one_sided["problems"] == ["one_paper_cited"]
    assert invalid["status"] == "unsupported" and invalid["invalid_sources"] == ["A9", "D1", "B99"]  # A9: not a supplied passage
    assert invalid["problems"] == ["no_valid_sources", "named_paper_not_cited"]
    assert uncited["status"] == "unsupported" and uncited["uncited_papers"] == ["C"]
    assert uncited["problems"] == ["named_paper_not_cited"]

    conflict, wrong_number = dim(comparison, "results")["statements"]
    assert conflict["kind"] == "conflict" and conflict["status"] == "stated" and conflict["unmatched_numbers"] == []
    assert wrong_number["status"] == "stated" and wrong_number["unmatched_numbers"] == ["97.3"]  # flagged, shown
    assert dim(comparison, "results")["note"] is None

    (absence,) = dim(comparison, "limitations")["statements"]  # B's analysis found no limitations
    assert absence["status"] == "unsupported" and absence["absent_papers"] == ["B"]
    assert absence["problems"] == ["paper_has_nothing_for_this_aspect"]  # missing information is not a difference


@pytest.mark.db
def test_a_note_stays_when_nothing_was_compared(db_session, owner_id, two) -> None:
    llm = FakeLLM(comparison_json(limitations={"statements": [], "note": "Only Paper A reports limitations."}))

    comparison = compare(db_session, llm, owner_id, list(two))

    assert dim(comparison, "limitations")["note"] == "Only Paper A reports limitations."


@pytest.mark.db
def test_the_budget_keeps_evidence_from_every_paper(db_session, owner_id, analyzed) -> None:
    papers = [
        analyzed(f"Paper {n}", f"Abstract of paper {n}.", key_findings=found(*(item(f"Finding {k}.", [k]) for k in (1, 2, 3, 4))))
        for n in range(3)
    ]
    llm = FakeLLM(comparison_json())
    everything = compare(db_session, llm, owner_id, papers)
    assert everything.result["coverage"] == {"passages_supplied": 12, "passages_omitted": 0}

    overviews = sum(len(text) for text in llm.calls[0]["context"][:3])
    one_each = max(len(text) for text in llm.calls[0]["context"][3:]) * 3
    tight = compare(db_session, FakeLLM(comparison_json()), owner_id, papers, budget=overviews + one_each)

    supplied = {letter: sum(p["supplied"] for p in ps) for letter, ps in tight.passages.items()}
    assert tight.result["coverage"]["passages_omitted"] > 0
    assert all(n >= 1 for n in supplied.values()), supplied  # taken in turns: no paper is left without evidence
    assert sum(len(ps) for ps in tight.passages.values()) == 12  # the matrix's references are all still shown


# --- refusals and failures -------------------------------------------------------------------


@pytest.mark.db
def test_papers_must_be_analyzed_and_the_users_own(db_session, owner_id, two, analyzed, storage, scope) -> None:
    a, _ = two
    raw = paper_service.upload_pdf(
        db_session, storage, owner_id, source=io.BytesIO(make_research_pdf(title="Unread")),
        filename="Unread.pdf", content_type="application/pdf", max_bytes=10 * 1024 * 1024,
    )  # fmt: skip
    llm = FakeLLM(comparison_json())

    with pytest.raises(ConflictError, match="Analyze this paper first: Unread"):
        compare(db_session, llm, owner_id, [a, raw])
    other = user_service.ensure_user(db_session, "grace@example.org", "grace").id
    theirs = analyzed("Theirs", "Their abstract.", owner=other)
    with pytest.raises(NotFoundError):
        compare(db_session, llm, owner_id, [a, theirs])
    with pytest.raises(ValueError):
        compare(db_session, llm, owner_id, [a, a])
    with pytest.raises(ValueError):
        compare(db_session, llm, owner_id, [a])
    assert llm.calls == []  # refused before any model request


@pytest.mark.db
@pytest.mark.parametrize(
    "llm",
    [
        FakeLLM("not json"),
        FakeLLM(json.dumps({"datasets": {"statements": [], "note": None}})),  # dimensions missing
        FakeLLM(comparison_json(datasets={"note": None, "statements": [statement("x", ["A1"], kind="contrast")]})),
        FakeLLM(comparison_json(), truncated=True),
    ],
    ids=["not-json", "missing-dimensions", "bad-kind", "cut-off"],
)
def test_invalid_output_is_rejected_and_nothing_is_stored(db_session, owner_id, two, llm) -> None:
    with pytest.raises(LLMError) as error:
        compare(db_session, llm, owner_id, list(two))
    assert error.value.code == "bad_response"
    assert owned(db_session, owner_id) == 0


# --- storage and staleness -------------------------------------------------------------------


@pytest.mark.db
def test_comparing_the_same_papers_again_replaces_the_comparison(db_session, owner_id, two) -> None:
    a, b = two
    first = compare(db_session, FakeLLM(comparison_json()), owner_id, [a, b])
    again = compare(db_session, FakeLLM(comparison_json()), owner_id, [b, a])  # same set, other order

    assert again.id == first.id
    assert owned(db_session, owner_id) == 1
    assert [p["paper_id"] for p in again.result["papers"]] == [str(b.id), str(a.id)]
    assert paper_comparison.get_comparison(db_session, owner_id, again.id)[1] is None
    assert [c.id for c, _ in paper_comparison.list_comparisons(db_session, owner_id)] == [again.id]


@pytest.mark.db
def test_staleness(db_session, owner_id, two, embedder, monkeypatch) -> None:
    a, b = two
    comparison = compare(db_session, FakeLLM(comparison_json()), owner_id, [a, b])

    paper_analysis.analyze_paper(db_session, embedder, FakeLLM(analysis_json()), owner_id, a.id, **ANALYSIS)
    assert paper_comparison.get_comparison(db_session, owner_id, comparison.id)[1] == "analysis_changed"

    monkeypatch.setattr(paper_comparison, "COMPARATOR_VERSION", paper_comparison.COMPARATOR_VERSION + 1)
    assert paper_comparison.get_comparison(db_session, owner_id, comparison.id)[1] == "comparator_changed"
    monkeypatch.undo()

    db_session.delete(db_session.get(Paper, b.id))  # as deleting a paper does (the row; its file aside)
    db_session.commit()
    stored, stale = paper_comparison.get_comparison(db_session, owner_id, comparison.id)
    assert stale == "paper_removed"  # the link went with the paper; the snapshot stays
    assert [p["title"] for p in stored.result["papers"]] == ["Sparse Retrieval", "Dense Retrieval"]


@pytest.mark.db
def test_another_users_comparison_is_not_found_and_deleting_works(db_session, owner_id, two) -> None:
    comparison = compare(db_session, FakeLLM(comparison_json()), owner_id, list(two))
    other = user_service.ensure_user(db_session, "grace@example.org", "grace").id

    with pytest.raises(NotFoundError):
        paper_comparison.get_comparison(db_session, other, comparison.id)
    with pytest.raises(NotFoundError):
        paper_comparison.delete_comparison(db_session, other, comparison.id)
    paper_comparison.delete_comparison(db_session, owner_id, comparison.id)
    links = select(func.count()).select_from(paper_comparison_papers).where(paper_comparison_papers.c.comparison_id == comparison.id)
    assert db_session.scalar(links) == 0
