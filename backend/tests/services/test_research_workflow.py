"""The research workflow: the graph walked step by step over stored analyses, comparison,
gaps and synthesis; skips that reuse current results; failures and resume without
repeating requests; and the synthesis' checks. FakeLLM plays each step's reply in order
(`replies`); the real model was checked on real papers (docs/ARCHITECTURE.md §6.21)."""

import io
import json
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models import ResearchWorkflow
from app.services import paper_comparison, paper_embedding, paper_processing, research_synthesis, research_workflow
from app.services import papers as paper_service
from app.services import workspaces as workspace_service
from app.services.errors import ConflictError, InvalidRequestError, LLMError
from app.services.paper_comparison import DIMENSIONS
from tests.fakes import ANALYSIS, FakeLLM, analysis_json, found, item, make_research_pdf
from tests.services.conftest import SMALL_CHUNKS

pytestmark = pytest.mark.db

LIMITS = research_workflow.Limits(
    analysis_top_k_per_aspect=ANALYSIS["top_k_per_aspect"],
    analysis_min_similarity=ANALYSIS["min_similarity"],
    analysis_max_context_chars=ANALYSIS["max_context_chars"],
    comparison_max_context_chars=60_000,
    gap_max_context_chars=100_000,
)


def comparison_json(**dimensions) -> str:
    return json.dumps({d.key: dimensions.get(d.key, {"statements": [], "note": None}) for d in DIMENSIONS})


def gaps_json(*gaps) -> str:
    return json.dumps({"gaps": list(gaps)})


def gap(kind, sources, basis="pattern", title="English only", description="Both papers evaluate only English text.", rationale="Paper A and Paper B say so.") -> dict:
    return {"kind": kind, "title": title, "description": description, "rationale": rationale, "basis": basis,
            "sources": list(sources), "research_question": None, "search_query": "multilingual retrieval"}  # fmt: skip


def synthesis_json(**sections) -> str:
    return json.dumps({key: sections.get(key, []) for key, _, _ in research_synthesis.SECTIONS})


def sentence(text, *statements) -> dict:
    return {"text": text, "statements": list(statements)}


COMPARISON = comparison_json(datasets={"statements": [
    {"kind": "similarity", "text": "Paper A and Paper B both evaluate on CorpusX.", "sources": ["A1", "B1"], "basis": "stated"},
    {"kind": "similarity", "text": "Paper A and Paper B use the same split.", "sources": ["A1"], "basis": "stated"},  # one paper cited: rejected
], "note": None})  # fmt: skip
GAPS = gaps_json(gap("repeated_limitation", ["A1", "B1"], basis="stated"), gap("opportunity", ["A1"], basis="hypothesis", title="Multilingual", description="Other languages may behave differently.", rationale="Paper A says so."))


@pytest.fixture
def corpus(db_session: Session, owner_id, analyzed):
    """Two analyzed papers, each stating an English-only limitation, in a workspace."""
    a = analyzed(
        "Sparse Retrieval", "We evaluate on CorpusX and reach 91.5 accuracy. Our method only handles English.",
        limitations=found(item("Only English text.")), datasets=found(item("Evaluated on CorpusX.", label="CorpusX")),
    )  # fmt: skip
    b = analyzed(
        "Dense Retrieval", "We evaluate on CorpusX and reach 88.2 accuracy. Only English queries were tested.",
        limitations=found(item("Only English queries.")), datasets=found(item("Evaluated on CorpusX.", label="CorpusX")),
    )  # fmt: skip
    workspace = workspace_service.create_workspace(db_session, owner_id, name="Retrieval", description=None)
    for paper in (a, b):
        paper_service.link_workspace(db_session, owner_id, paper.id, workspace.id)
    return workspace, a, b


def run(db, scope, embedder, owner_id, workspace, papers, llm) -> ResearchWorkflow:
    workflow = research_workflow.start_workflow(db, owner_id, workspace.id, [p.id for p in papers])
    research_workflow.run_workflow(scope, embedder, llm, LIMITS, workflow.id)
    db.expire_all()
    return db.get(ResearchWorkflow, workflow.id)


def statuses(workflow: ResearchWorkflow) -> list[tuple[str, str]]:
    return [(s["kind"], s["status"]) for s in workflow.steps]


# --- the whole graph ----------------------------------------------------------------------


def test_the_workflow_reuses_current_analyses_and_cites_only_verified_statements(db_session, owner_id, scope, embedder, corpus) -> None:
    workspace, a, b = corpus
    llm = FakeLLM()
    llm.replies = [COMPARISON, GAPS, synthesis_json(
        overview=[sentence("Paper A and Paper B both evaluate on CorpusX.", "C1")],
        limitations=[sentence("Paper A and Paper B evaluate only English text.", "g1", "LA1", "LB1")],
        findings=[sentence("Paper A reaches 99.9 accuracy on CorpusX.", "C1")],
        methods=[sentence("Paper B uses dense vectors.", "LA1"), sentence("They use the same split.", "C2", "X9")],
        open_questions=[sentence("Other languages may behave differently for Paper A.", "G2", "C1")],
    )]  # fmt: skip
    workflow = run(db_session, scope, embedder, owner_id, workspace, [a, b], llm)

    assert workflow.status == "completed"
    assert statuses(workflow) == [("analyze", "skipped"), ("analyze", "skipped"), ("compare", "completed"), ("find_gaps", "completed"), ("synthesize", "completed")]
    assert len(llm.calls) == 3  # no retrieval or re-analysis: the analyses were current
    assert research_workflow.llm_requests(workflow) == 3
    assert "reused" in workflow.steps[0]["detail"] and "1 rejected by the checks" in workflow.steps[2]["detail"]
    result = workflow.result

    # The model only ever saw verified statements: the rejected comparison statement isn't one.
    context = "\n".join(llm.calls[2]["context"])
    assert "[C1]" in context and "same split" not in context and "[G1]" in context and "[LA1]" in context
    assert result["coverage"]["excluded"] == {"comparison_unsupported": 1}

    sections = {s["key"]: s["sentences"] for s in result["sections"]}
    (overview,) = sections["overview"]
    assert (overview["status"], overview["basis"], overview["statements"]) == ("supported", "stated", ["C1"])
    assert overview["sources"] == [{"letter": "A", "number": 1}, {"letter": "B", "number": 1}]
    for ref in overview["sources"]:  # every reference resolves to a stored passage, with its pages
        passage = next(p for p in result["passages"][ref["letter"]] if p["number"] == ref["number"])
        assert passage["text"] and passage["page_label"].startswith("p")
    (limitation,) = sections["limitations"]
    assert limitation["statements"] == ["G1", "LA1", "LB1"] and limitation["status"] == "supported"  # ids are matched case-insensitively
    (finding,) = sections["findings"]
    assert finding["unmatched_numbers"] == ["99.9"]  # flagged: not in the cited statement or its passages
    named, unknown = sections["methods"]
    assert (named["status"], named["problems"], named["uncovered_papers"]) == ("unsupported", ["named_paper_not_cited"], ["B"])
    assert (unknown["status"], unknown["invalid_statements"]) == ("unsupported", ["C2", "X9"])  # C2 was never supplied
    (question,) = sections["open_questions"]
    assert question["basis"] == "hypothesis"  # as weak as its weakest statement
    assert result["recurring_limitations"] == {"across_papers": ["G1"], "by_paper": {"A": ["LA1"], "B": ["LB1"]}}
    assert result["coverage"]["unsupported_sentences"] == 2


def test_a_second_run_reuses_the_comparison_and_gaps(db_session, owner_id, scope, embedder, corpus) -> None:
    workspace, a, b = corpus
    first = FakeLLM()
    first.replies = [COMPARISON, GAPS, synthesis_json()]
    run(db_session, scope, embedder, owner_id, workspace, [a, b], first)
    again = FakeLLM()
    again.replies = [synthesis_json(overview=[sentence("Paper A and Paper B both evaluate on CorpusX.", "C1")])]
    workflow = run(db_session, scope, embedder, owner_id, workspace, [a, b], again)
    assert statuses(workflow)[2:] == [("compare", "skipped"), ("find_gaps", "skipped"), ("synthesize", "completed")]
    assert len(again.calls) == 1 and research_workflow.llm_requests(workflow) == 1


def test_a_comparison_lettered_differently_is_not_reused(db_session, owner_id, scope, embedder, corpus) -> None:
    workspace, a, b = corpus
    paper_comparison.compare_papers(db_session, FakeLLM(comparison_json()), owner_id, [b.id, a.id], max_context_chars=60_000)  # B is "A" there
    llm = FakeLLM()
    llm.replies = [COMPARISON, GAPS, synthesis_json()]
    workflow = run(db_session, scope, embedder, owner_id, workspace, [a, b], llm)
    assert statuses(workflow)[2] == ("compare", "completed") and len(llm.calls) == 3


def test_a_paper_not_analyzed_yet_is_analyzed_in_its_step(db_session, owner_id, scope, storage, embedder, corpus) -> None:
    workspace, a, _ = corpus
    paper = paper_service.upload_pdf(
        db_session, storage, owner_id, source=io.BytesIO(make_research_pdf(title="Hybrid Retrieval", abstract="We combine both.", body_pages=2)),
        filename="h.pdf", content_type="application/pdf", max_bytes=10 * 1024 * 1024, workspace_id=workspace.id,
    )  # fmt: skip
    paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS)
    paper_embedding.run_embedding(scope, embedder, paper.file.id)
    db_session.expire_all()
    llm = FakeLLM()
    llm.replies = [analysis_json(limitations=found(item("Small data."))), comparison_json(), gaps_json(), synthesis_json()]
    workflow = run(db_session, scope, embedder, owner_id, workspace, [a, paper], llm)
    assert statuses(workflow)[:2] == [("analyze", "skipped"), ("analyze", "completed")]
    assert workflow.steps[1]["detail"].startswith("Analyzed, from") and len(llm.calls) == 4
    assert "LB1" in workflow.result["statements"]  # the new analysis' limitation reached the synthesis


# --- failures and resume ----------------------------------------------------------------


def test_a_failed_step_stops_the_run_and_resume_repeats_nothing_that_finished(db_session, owner_id, scope, embedder, corpus) -> None:
    workspace, a, b = corpus
    llm = FakeLLM()
    llm.replies = [COMPARISON, LLMError("rate_limited", "Too many requests: wait a minute.", retry_after=30)]
    workflow = run(db_session, scope, embedder, owner_id, workspace, [a, b], llm)
    assert workflow.status == "failed" and workflow.result is None
    assert statuses(workflow)[2:] == [("compare", "completed"), ("find_gaps", "failed"), ("synthesize", "pending")]
    assert workflow.steps[3]["error"] == {"code": "rate_limited", "message": "Too many requests: wait a minute.", "retry_after": 30}
    assert workflow.comparison_id is not None  # the finished step's output is kept

    with pytest.raises(ConflictError, match="still running"):
        db_session.execute(update(ResearchWorkflow).where(ResearchWorkflow.id == workflow.id).values(status="running", heartbeat_at=datetime.now(UTC)))
        research_workflow.resume_workflow(db_session, owner_id, workflow.id)
    db_session.execute(update(ResearchWorkflow).where(ResearchWorkflow.id == workflow.id).values(status="failed"))

    research_workflow.resume_workflow(db_session, owner_id, workflow.id)
    retry = FakeLLM()
    retry.replies = [GAPS, synthesis_json()]
    research_workflow.run_workflow(scope, embedder, retry, LIMITS, workflow.id)
    db_session.expire_all()
    workflow = db_session.get(ResearchWorkflow, workflow.id)
    assert workflow.status == "completed" and len(retry.calls) == 2  # gaps and synthesis only: the comparison wasn't repeated
    assert workflow.steps[3]["error"] is None
    with pytest.raises(ConflictError, match="complete"):
        research_workflow.resume_workflow(db_session, owner_id, workflow.id)


def test_a_bad_synthesis_reply_fails_the_step_and_stores_nothing(db_session, owner_id, scope, embedder, corpus) -> None:
    workspace, a, b = corpus
    llm = FakeLLM()
    llm.replies = [COMPARISON, GAPS, '{"overview": "not a list"}']
    workflow = run(db_session, scope, embedder, owner_id, workspace, [a, b], llm)
    assert workflow.status == "failed" and workflow.result is None
    assert workflow.steps[-1]["error"]["code"] == "bad_response"


def test_an_interrupted_run_can_be_resumed(db_session, owner_id, corpus) -> None:
    workspace, a, b = corpus
    workflow = research_workflow.start_workflow(db_session, owner_id, workspace.id, [a.id, b.id])
    assert not research_workflow.is_interrupted(workflow)
    with pytest.raises(ConflictError, match="Another research workflow"):
        research_workflow.start_workflow(db_session, owner_id, workspace.id, [b.id, a.id])
    long_ago = datetime.now(UTC) - research_workflow.STALE_AFTER - timedelta(minutes=1)
    steps = [{**s, "status": "running"} if i == 2 else s for i, s in enumerate(workflow.steps)]
    db_session.execute(update(ResearchWorkflow).where(ResearchWorkflow.id == workflow.id).values(status="running", heartbeat_at=long_ago, steps=steps))
    db_session.expire_all()
    workflow = db_session.get(ResearchWorkflow, workflow.id)
    assert research_workflow.is_interrupted(workflow)
    resumed = research_workflow.resume_workflow(db_session, owner_id, workflow.id)
    assert resumed.status == "queued" and resumed.steps[2]["status"] == "pending"


# --- starting ---------------------------------------------------------------------------


def test_what_a_workflow_can_start_from(db_session, owner_id, corpus, analyzed) -> None:
    workspace, a, b = corpus
    outside = analyzed("Elsewhere", "Not in the workspace.")
    with pytest.raises(InvalidRequestError, match="Not in Retrieval: Elsewhere"):
        research_workflow.start_workflow(db_session, owner_id, workspace.id, [a.id, outside.id])
    pending = paper_service.create_paper(db_session, owner_id, {"title": "Metadata only"}, metadata_source="openalex")
    paper_service.link_workspace(db_session, owner_id, pending.id, workspace.id)
    with pytest.raises(ConflictError, match="Not ready to analyze .*Metadata only"):
        research_workflow.start_workflow(db_session, owner_id, workspace.id, [a.id, pending.id])
    with pytest.raises(ValueError, match="2 to 5 different papers"):
        research_workflow.start_workflow(db_session, owner_id, workspace.id, [a.id, a.id])
    workflow = research_workflow.start_workflow(db_session, owner_id, workspace.id, [b.id, a.id])
    assert [s["letter"] for s in workflow.steps[:2]] == ["A", "B"] and workflow.steps[0]["paper_id"] == str(b.id)
    assert [s["kind"] for s in workflow.steps] == ["analyze", "analyze", "compare", "find_gaps", "synthesize"]


# --- the synthesis on its own -------------------------------------------------------------


def evidence(statements: dict) -> research_synthesis.Evidence:
    papers = [research_synthesis.WorkflowPaper("A", uuid.uuid4(), "One", None), research_synthesis.WorkflowPaper("B", uuid.uuid4(), "Two", None)]
    return research_synthesis.Evidence(papers=papers, statements=statements, passages={"A": {1: {"text": "We use 12 layers."}}})


def statement(papers, basis="stated", text="They train on BooksCorpus.", sources=({"letter": "A", "number": 1},)) -> dict:
    return {"source": "comparison", "kind": "similarity", "topic": "Datasets", "text": text, "basis": basis, "papers": papers, "sources": list(sources), "flags": {}}


def test_sentences_are_checked_against_their_statements() -> None:
    ev = evidence({"C1": statement(["A", "B"]), "G1": statement(["A"], basis="pattern")})
    check = lambda text, *ids: research_synthesis.validate_sentence(research_synthesis.SynthesisSentence(text=text, statements=list(ids)), ev)  # noqa: E731
    assert check("Paper A uses 12 layers.", "C1")["unmatched_numbers"] == []  # the number is in the cited passage
    assert check("Paper A uses 24 layers.", "C1")["unmatched_numbers"] == ["24"]
    assert check("Both train on BooksCorpus.", "[C1]", "c1")["statements"] == ["C1"]
    assert check("Paper B trains on it.", "G1")["problems"] == ["named_paper_not_cited"]
    assert check("Nothing cited.")["problems"] == ["no_valid_statements"]
    assert check("Paper A and Paper B agree.", "C1", "G1")["basis"] == "pattern"
    assert check("No prior work has ever studied this.", "C1")["overclaims"]
    assert check("These three papers agree.", "C1")["miscounts"]


def test_nothing_verified_means_no_request() -> None:
    llm = FakeLLM()
    result, response = research_synthesis.synthesize(llm, evidence({}))
    assert response is None and llm.calls == []
    assert all(s["sentences"] == [] for s in result["sections"])
