"""research_gaps: built from stored analyses, one structured LLM request, evidence levels
checked in code (stated rests on stated items, patterns need two papers, opportunities
are hypotheses), corpus limits, workspaces, storage and staleness. FakeLLM returns JSON
we write; the model's real behaviour was checked live (docs/ARCHITECTURE.md §6.17)."""

import json
import uuid

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import GapAnalysis, Paper
from app.services import paper_analysis, research_gaps
from app.services import papers as paper_service
from app.services import users as user_service
from app.services import workspaces as workspace_service
from app.services.errors import ConflictError, LLMError, NotFoundError
from app.services.research_gaps import WHOLE_CORPUS, miscounts, overclaims
from tests.fakes import ANALYSIS, FakeLLM, analysis_json, found, item

BUDGET = 100_000


def gaps_json(*gaps) -> str:
    return json.dumps({"gaps": list(gaps)})


def gap(kind, sources, basis="pattern", *, title="A gap", description="Both papers evaluate only English text.", rationale="Paper A and Paper B say so.", question=None, query="multilingual retrieval evaluation") -> dict:
    return {
        "kind": kind, "title": title, "description": description, "rationale": rationale, "basis": basis,
        "sources": list(sources), "research_question": question, "search_query": query,
    }  # fmt: skip


@pytest.fixture
def pair(analyzed):
    """A and B both state an English-only limitation (passages 1–2). B's future work is
    an inferred item on passage 3; B's results cite passage 4."""
    a = analyzed(
        "Sparse Retrieval", "We evaluate on CorpusX and reach 91.5 accuracy. Our method only handles English.",
        limitations=found(item("Only English text.")),
        key_findings=found(item("Reaches 91.5 accuracy on CorpusX.")),
        datasets=found(item("Evaluated on CorpusX.", label="CorpusX")),
    )  # fmt: skip
    b = analyzed(
        "Dense Retrieval", "We evaluate on CorpusX and reach 88.2 accuracy. Only English queries were tested.",
        limitations=found(item("Only English queries.")),
        future_directions=found(item("Other languages may help.", sources=[3], basis="inferred")),
        key_findings=found(item("Reaches 88.2 accuracy on CorpusX.", sources=[4])),
    )  # fmt: skip
    return a, b


def find(db, llm, owner, papers=None, workspace=None, budget=BUDGET):
    return research_gaps.find_gaps(
        db, llm, owner, paper_ids=[p.id for p in papers] if papers else None, workspace_id=workspace, max_context_chars=budget
    )


def owned(db: Session, owner: uuid.UUID) -> int:
    return db.scalar(select(func.count()).select_from(GapAnalysis).where(GapAnalysis.owner_id == owner))


def only_gap(analysis: GapAnalysis) -> dict:
    (g,) = analysis.result["gaps"]
    return g


# --- built from the analyses ------------------------------------------------------------------


@pytest.mark.db
def test_one_request_built_from_the_stored_analyses(db_session, owner_id, pair) -> None:
    a, b = pair
    llm = FakeLLM(gaps_json())

    analysis = find(db_session, llm, owner_id, [b, a])  # the order given letters them

    assert len(llm.calls) == 1  # no retrieval, no re-analysis
    call = llm.calls[0]
    header_b, header_a = call["context"][:2]
    assert header_b.startswith('Paper A: "Dense Retrieval"') and header_a.startswith('Paper B: "Sparse Retrieval"')
    assert "Limitations:\n- Only English queries. [A1, A2]" in header_b
    assert "Future research directions:\n- Other languages may help. (an interpretation, not stated) [A3]" in header_b
    assert "Future research directions: NOT FOUND in the passages analyzed." in header_a
    assert "Research objectives" not in header_a  # objectives aren't read (mostly inferred)
    assert any(c.startswith("Passage A4 (Paper A,") for c in call["context"])
    assert call["response_schema"]["properties"]["gaps"]["type"] == "array"
    assert "small sample, not the literature" in call["system"] and "Never write that something has never been studied" in call["system"]
    assert [p["letter"] + p["title"] for p in analysis.result["papers"]] == ["ADense Retrieval", "BSparse Retrieval"]
    corpus = analysis.result["corpus"]
    assert corpus["size"] == 2 and corpus["workspace"] is None and corpus["not_analyzed"] == []
    aspects = {x["key"]: x["found"] for x in corpus["aspects"]}
    assert aspects["limitations"] == ["A", "B"] and aspects["future_directions"] == ["A"] and aspects["methodology"] == []
    assert analysis.result["gaps"] == []


@pytest.mark.db
def test_each_papers_stated_limitations_are_kept_without_synthesis(db_session, owner_id, pair) -> None:
    a, b = pair
    analysis = find(db_session, FakeLLM(gaps_json()), owner_id, [a, b])

    stated = {s["letter"]: s for s in analysis.result["stated"]}
    assert [i["text"] for i in stated["A"]["limitations"]] == ["Only English text."]
    assert stated["B"]["future_directions"] == []  # B's future work is only an interpretation: not "stated"
    assert {p["number"] for p in analysis.passages["B"]} >= {1, 2, 3, 4}


# --- the evidence level: checked, only ever lowered -------------------------------------------


@pytest.mark.db
def test_a_stated_repeated_limitation_rests_on_both_papers_stated_items(db_session, owner_id, pair) -> None:
    g = only_gap(find(db_session, FakeLLM(gaps_json(gap("repeated_limitation", ["A1", "B2"], "stated"))), owner_id, list(pair)))

    assert g["status"] == g["level"] == "stated" and g["adjustment"] is None
    assert g["papers"] == ["A", "B"] and g["sources"] == [{"letter": "A", "number": 1}, {"letter": "B", "number": 2}]
    assert g["search_query"] == "multilingual retrieval evaluation"


@pytest.mark.db
def test_stated_without_a_stated_item_behind_it_becomes_a_pattern(db_session, owner_id, pair) -> None:
    # B3 is only an inferred future-work item; B4 is a result, not a limitation.
    for b_source in ("B3", "B4"):
        g = only_gap(find(db_session, FakeLLM(gaps_json(gap("repeated_limitation", ["A1", b_source], "stated"))), owner_id, list(pair)))
        assert g["basis"] == "stated" and g["level"] == g["status"] == "pattern"
        assert g["adjustment"] == {"from": "stated", "reason": "not_stated_in_cited_passages", "papers": ["B"]}


@pytest.mark.db
def test_one_paper_is_never_a_pattern_or_a_stated_gap_across_papers(db_session, owner_id, pair) -> None:
    stated_one = only_gap(find(db_session, FakeLLM(gaps_json(gap("underexplored_direction", ["B4"], "stated", rationale="Paper B only."))), owner_id, list(pair)))
    assert stated_one["status"] == "hypothesis" and stated_one["adjustment"]["reason"] == "not_stated_in_cited_passages"

    pattern_one = only_gap(find(db_session, FakeLLM(gaps_json(gap("methodological_weakness", ["A1"], "pattern", rationale="Paper A only."))), owner_id, list(pair)))
    assert pattern_one["status"] == "hypothesis" and pattern_one["adjustment"] == {"from": "pattern", "reason": "one_paper_cited", "papers": ["A"]}

    stated_ok = only_gap(find(db_session, FakeLLM(gaps_json(gap("methodological_weakness", ["A2"], "stated", rationale="Paper A says so."))), owner_id, list(pair)))
    assert stated_ok["status"] == "stated"  # one paper stating its own weakness is a stated gap of one paper


@pytest.mark.db
def test_an_opportunity_is_always_a_hypothesis(db_session, owner_id, pair) -> None:
    g = only_gap(
        find(
            db_session,
            FakeLLM(gaps_json(gap("opportunity", ["A1", "B1"], "stated", question="Does the method transfer to other languages?"))),
            owner_id,
            list(pair),
        )
    )
    assert g["status"] == "hypothesis" and g["adjustment"] == {"from": "stated", "reason": "opportunity_is_hypothesis", "papers": []}
    assert g["research_question"] == "Does the method transfer to other languages?"


# --- rejected gaps ----------------------------------------------------------------------------


@pytest.mark.db
def test_gaps_that_fail_a_check_are_unsupported(db_session, owner_id, pair) -> None:
    analysis = find(
        db_session,
        FakeLLM(
            gaps_json(
                gap("repeated_limitation", ["A1"], "stated", rationale="Paper A says so."),  # one paper
                gap("conflicting_findings", ["B4"], "pattern", rationale="Paper B."),  # one paper
                gap("methodological_weakness", ["A1"], "pattern", rationale="Paper A and Paper B."),  # B named, not cited
                gap("opportunity", ["A99", "C1", "nonsense"], "hypothesis", rationale="The passages."),  # nothing real
            )
        ),
        owner_id,
        list(pair),
    )
    one, conflict, named, none = analysis.result["gaps"]
    assert one["status"] == "unsupported" and one["problems"] == ["needs_two_papers"]
    assert conflict["problems"] == ["needs_two_papers"]
    assert named["problems"] == ["named_paper_not_cited"] and named["uncited_papers"] == ["B"] and named["papers"] == ["A", "B"]
    assert none["problems"] == ["no_valid_sources"] and none["invalid_sources"] == ["A99", "C1", "nonsense"]


@pytest.mark.db
def test_numbers_and_overclaims_are_flagged_on_shown_gaps(db_session, owner_id, pair) -> None:
    g = only_gap(
        find(
            db_session,
            FakeLLM(gaps_json(gap(
                "repeated_limitation", ["A1", "B1"], "stated",
                description="Multilingual retrieval has never been studied. Paper A reaches 97.3 accuracy.",
                rationale="Paper A and Paper B only test English.",
            ))),
            owner_id,
            list(pair),
        )
    )  # fmt: skip
    assert g["status"] == "stated"  # flags, not rejections
    assert g["overclaims"] == ["has never been studied"]
    assert g["unmatched_numbers"] == ["97.3"]


@pytest.mark.db
def test_a_claim_about_every_paper_that_cites_fewer_is_flagged(db_session, owner_id, pair) -> None:
    analysis = find(
        db_session,
        FakeLLM(gaps_json(
            gap("underexplored_direction", ["A1"], "pattern", description="None of these papers evaluates on other languages.", rationale="The passages."),
            gap("underexplored_direction", ["A1", "B1"], "pattern", description="None of these papers evaluates on other languages."),
            gap("underexplored_direction", ["B4"], "pattern", description="Scaling remains expensive.", rationale="The passages."),
        )),
        owner_id,
        list(pair),
    )  # fmt: skip
    assert [g["speaks_for_all"] for g in analysis.result["gaps"]] == [True, False, False]
    assert [g["miscounts"] for g in analysis.result["gaps"]] == [[], [], []]


def test_claims_about_the_whole_set_and_its_size_are_recognized() -> None:
    whole = [
        "None of these four papers evaluates on X.",
        "None of these generative retrieval-augmented systems learns retrieval end-to-end.",  # live, Session 4.2
        "The retrieval approaches in these papers focus primarily on text.",  # live
        "All four papers rely on Wikipedia.",
        "these papers rely on Wikipedia",
    ]
    assert all(WHOLE_CORPUS.search(t) for t in whole)
    assert not any(WHOLE_CORPUS.search(t) for t in ["Paper B plans to scale.", "Scaling remains expensive.", "It may help these tasks."])
    assert miscounts("None of these five papers jointly pre-trains them.", 4) == ["these five papers"]  # live
    assert miscounts("All 4 papers and all four papers; two of the four papers.", 4) == []
    assert miscounts("Of the 3 papers, two agree.", 4) == ["Of the 3 papers"]


def test_the_schema_requires_only_fields_it_defines() -> None:
    gap_schema = research_gaps.response_schema()["properties"]["gaps"]["items"]
    assert set(gap_schema["required"]) == set(gap_schema["properties"]) >= {"title", "kind", "basis", "sources"}
    assert gap_schema["properties"]["kind"]["enum"] == [k.key for k in research_gaps.KINDS]


def test_overclaims_are_claims_about_all_research_not_about_these_papers() -> None:
    assert overclaims("This has never been studied.") == ["has never been studied"]
    assert overclaims("No prior work evaluates it. It remains largely unexplored.") == ["No prior work", "remains largely unexplored"]
    assert overclaims("The literature lacks a benchmark; the field has not addressed it.") == ["The literature lacks", "the field has not"]
    assert overclaims("Robustness is underexplored in the literature.") == ["underexplored in the literature"]
    # Kept to the corpus: fine.
    assert overclaims("Robustness has not been evaluated in these papers.") == []
    assert overclaims("None of the selected papers has studied it, and Paper B has never been tested on it.") == []
    assert overclaims("Both papers evaluate only English text.") == []


# --- passages and budget ----------------------------------------------------------------------


@pytest.mark.db
def test_limitations_and_future_work_come_first_in_the_budget(db_session, owner_id, analyzed) -> None:
    papers = [
        analyzed(
            title, "An abstract.",
            datasets=found(item("Data.", sources=[1])),
            key_findings=found(item("A result.", sources=[2])),
            limitations=found(item("A limitation.", sources=[3])),
        )  # fmt: skip
        for title in ("Paper One", "Paper Two")
    ]
    probe = FakeLLM(gaps_json())
    find(db_session, probe, owner_id, papers)
    headers = sum(len(c) for c in probe.calls[0]["context"] if c.startswith("Paper "))
    passage = max(len(c) for c in probe.calls[0]["context"] if c.startswith("Passage "))

    analysis = find(db_session, FakeLLM(gaps_json()), owner_id, papers, budget=headers + 2 * passage + 10)  # two passages fit

    for letter in "AB":
        supplied = [p["number"] for p in analysis.passages[letter] if p["supplied"]]
        assert supplied[0] == 3  # the limitation's passage first, for every paper (in turns)
    assert analysis.result["corpus"]["passages_omitted"] > 0


# --- the corpus: papers or a workspace --------------------------------------------------------


@pytest.mark.db
def test_a_workspace_corpus_is_its_analyzed_papers_oldest_first(db_session, owner_id, pair, analyzed) -> None:
    a, b = pair
    paper_service.update_paper(db_session, owner_id, a.id, {"publication_year": 2021})
    paper_service.update_paper(db_session, owner_id, b.id, {"publication_year": 2019})
    pending = paper_service.create_paper(db_session, owner_id, {"title": "Not analyzed yet"}, metadata_source="openalex")
    workspace = workspace_service.create_workspace(db_session, owner_id, name="Retrieval", description=None)
    for paper in (a, b, pending):
        paper_service.link_workspace(db_session, owner_id, paper.id, workspace.id)

    analysis = find(db_session, FakeLLM(gaps_json()), owner_id, workspace=workspace.id)

    assert [p["title"] for p in analysis.result["papers"]] == ["Dense Retrieval", "Sparse Retrieval"]  # 2019, then 2021
    corpus = analysis.result["corpus"]
    assert corpus["workspace"] == {"id": str(workspace.id), "name": "Retrieval"}
    assert corpus["not_analyzed"] == [{"paper_id": str(pending.id), "title": "Not analyzed yet"}]
    assert corpus["years"] == [2019, 2021]
    assert analysis.workspace_id == workspace.id
    assert research_gaps.get_gap_analysis(db_session, owner_id, analysis.id)[1] is None

    # Another analyzed paper joins the workspace: the gap analysis no longer covers it.
    third = analyzed("Hybrid Retrieval", "An abstract.", limitations=found(item("Slow.")))
    paper_service.link_workspace(db_session, owner_id, third.id, workspace.id)
    assert research_gaps.get_gap_analysis(db_session, owner_id, analysis.id)[1] == "workspace_changed"
    # The same papers chosen by hand: one analysis per set, now not tied to the workspace.
    by_hand = find(db_session, FakeLLM(gaps_json()), owner_id, [a, b])
    assert by_hand.id == analysis.id and by_hand.workspace_id is None
    assert research_gaps.get_gap_analysis(db_session, owner_id, analysis.id)[1] is None


@pytest.mark.db
def test_a_workspace_with_too_few_analyzed_papers_is_refused(db_session, owner_id, pair) -> None:
    a, _ = pair
    workspace = workspace_service.create_workspace(db_session, owner_id, name="Small", description=None)
    paper_service.link_workspace(db_session, owner_id, a.id, workspace.id)
    pending = paper_service.create_paper(db_session, owner_id, {"title": "Pending"}, metadata_source="arxiv")
    paper_service.link_workspace(db_session, owner_id, pending.id, workspace.id)
    llm = FakeLLM(gaps_json())

    with pytest.raises(ConflictError, match="Analyze at least 2 of this workspace's papers first: 1 of 2 is analyzed"):
        find(db_session, llm, owner_id, workspace=workspace.id)
    other = user_service.ensure_user(db_session, "grace@example.org", "grace")
    with pytest.raises(NotFoundError):
        find(db_session, llm, other.id, workspace=workspace.id)
    assert llm.calls == []


@pytest.mark.db
def test_unanalyzed_or_foreign_papers_are_refused_before_any_request(db_session, owner_id, pair) -> None:
    a, b = pair
    pending = paper_service.create_paper(db_session, owner_id, {"title": "Pending"}, metadata_source="arxiv")
    llm = FakeLLM(gaps_json())

    with pytest.raises(ConflictError, match="Analyze this paper first: Pending"):
        find(db_session, llm, owner_id, [a, pending])
    other = user_service.ensure_user(db_session, "grace@example.org", "grace")
    with pytest.raises(NotFoundError):
        find(db_session, llm, other.id, [a, b])
    with pytest.raises(ValueError):
        find(db_session, llm, owner_id, [a])
    with pytest.raises(ValueError):
        research_gaps.find_gaps(db_session, llm, owner_id, max_context_chars=BUDGET)  # neither papers nor workspace
    assert llm.calls == []


# --- invalid output, storage, staleness -------------------------------------------------------


@pytest.mark.db
def test_unusable_output_stores_nothing(db_session, owner_id, pair) -> None:
    replies = [
        FakeLLM(gaps_json(), truncated=True),
        FakeLLM("not json"),
        FakeLLM(json.dumps({"gaps": [{"kind": "speculation", "title": "x"}]})),
        FakeLLM(json.dumps({"gaps": [], "extra": 1})),
    ]
    for llm in replies:
        with pytest.raises(LLMError) as error:
            find(db_session, llm, owner_id, list(pair))
        assert error.value.code == "bad_response"
    assert owned(db_session, owner_id) == 0


@pytest.mark.db
def test_the_same_papers_replace_their_analysis_and_staleness_is_reported(db_session, owner_id, embedder, storage, pair, monkeypatch) -> None:
    a, b = pair
    first = find(db_session, FakeLLM(gaps_json()), owner_id, [a, b])
    again = find(db_session, FakeLLM(gaps_json(gap("repeated_limitation", ["A1", "B1"]))), owner_id, [b, a])
    assert again.id == first.id and owned(db_session, owner_id) == 1
    assert research_gaps.get_gap_analysis(db_session, owner_id, first.id)[1] is None

    monkeypatch.setattr(research_gaps, "FINDER_VERSION", research_gaps.FINDER_VERSION + 1)
    assert research_gaps.get_gap_analysis(db_session, owner_id, first.id)[1] == "finder_changed"
    monkeypatch.undo()

    paper_analysis.analyze_paper(db_session, embedder, FakeLLM(analysis_json()), owner_id, a.id, **ANALYSIS)
    assert research_gaps.get_gap_analysis(db_session, owner_id, first.id)[1] == "analysis_changed"

    paper_service.delete_paper(db_session, storage, owner_id, b.id)
    analysis, stale = research_gaps.get_gap_analysis(db_session, owner_id, first.id)
    assert stale == "paper_removed" and len(analysis.result["papers"]) == 2  # what was analyzed is still shown

    other = user_service.ensure_user(db_session, "grace@example.org", "grace")
    with pytest.raises(NotFoundError):
        research_gaps.get_gap_analysis(db_session, other.id, first.id)
    research_gaps.delete_gap_analysis(db_session, owner_id, first.id)
    assert owned(db_session, owner_id) == 0
    assert db_session.get(Paper, a.id) is not None  # papers stay
