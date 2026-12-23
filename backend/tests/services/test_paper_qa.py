"""paper_qa: the RAG workflow over one paper.

FakeEmbedder makes the right passage knowable (a question equal to a chunk's text
scores 1.0, anything else ≈ 0), and FakeLLM records exactly what the model was sent,
so these tests check the plumbing: scope, prompt, context, anchors, budget, the
no-LLM path, grounding checks and errors. Answer quality was checked by hand with
real papers and the real model (docs/ARCHITECTURE.md §6.12).
"""

import io
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import pytest
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models import Paper, PaperChunk
from app.services import paper_embedding, paper_processing, paper_qa
from app.services import papers as paper_service
from app.services import users as user_service
from app.services.chunking import ChunkingConfig
from app.services.errors import ConflictError, LLMError, NotFoundError
from app.storage import LocalFileStorage
from tests.fakes import FakeEmbedder, FakeLLM, make_research_pdf

SMALL_CHUNKS = ChunkingConfig(chunk_size=40, overlap=8, min_tokens=5)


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
    def _add(title: str, *, embed: bool = True, owner: uuid.UUID | None = None) -> Paper:
        paper = paper_service.upload_pdf(
            db_session,
            storage,
            owner or owner_id,
            source=io.BytesIO(make_research_pdf(title=title, body_pages=3)),
            filename=f"{title}.pdf",
            content_type="application/pdf",
            max_bytes=10 * 1024 * 1024,
        )
        paper_processing.run_extraction(scope, storage, paper.file.id, SMALL_CHUNKS)
        if embed:
            paper_embedding.run_embedding(scope, embedder, paper.file.id)
        db_session.expire_all()
        return db_session.get(Paper, paper.id)

    return _add


def chunks(db: Session, paper: Paper) -> list[PaperChunk]:
    return list(db.scalars(select(PaperChunk).where(PaperChunk.paper_file_id == paper.file.id).order_by(PaperChunk.chunk_index)))


def ask(db, embedder, llm, owner_id, paper, question, **kwargs) -> paper_qa.PaperAnswer:
    kwargs.setdefault("top_k", 4)
    kwargs.setdefault("min_similarity", 0.45)
    kwargs.setdefault("max_context_chars", 20_000)
    return paper_qa.answer_question(db, embedder, llm, owner_id, paper.id, question, **kwargs)


# --- the workflow ----------------------------------------------------------------------------


@pytest.mark.db
def test_the_question_is_answered_from_this_papers_passages_only(db_session, embedder, owner_id, add_paper) -> None:
    paper, other = add_paper("Target Paper"), add_paper("Other Paper")
    target = chunks(db_session, paper)[5]
    llm = FakeLLM("The method is described here [2].")

    answer = ask(db_session, embedder, llm, owner_id, paper, target.text)

    call = llm.calls[0]
    assert call["prompt"] == target.text and call["system"] == paper_qa.SYSTEM_RULES
    own_texts = {c.text for c in chunks(db_session, paper)}
    other_only = {c.text for c in chunks(db_session, other)} - own_texts
    sent = "\n".join(call["context"])
    assert target.text in sent
    assert not any(text in sent for text in other_only)  # never another paper's passages
    assert {s.hit.paper_id for s in answer.sources} == {paper.id}
    assert answer.status == "answered" and answer.answer == "The method is described here [2]."
    assert answer.model == "fake-llm" and answer.passages_retrieved >= 1


@pytest.mark.db
def test_passages_carry_their_location_and_the_abstract_is_always_included(db_session, embedder, owner_id, add_paper) -> None:
    paper = add_paper("A Paper")
    target = chunks(db_session, paper)[6]
    llm = FakeLLM("Answer [1][2].")

    answer = ask(db_session, embedder, llm, owner_id, paper, target.text)

    kinds = [s.kind for s in answer.sources]
    assert kinds[0] == "abstract" and "retrieved" in kinds
    first = answer.sources[0]
    assert first.similarity is None and first.hit.section and "abstract" in first.hit.section.lower()
    retrieved = next(s for s in answer.sources if s.hit.chunk_index == target.chunk_index)
    assert retrieved.kind == "retrieved" and retrieved.similarity == pytest.approx(1.0, abs=1e-5)
    assert [s.number for s in answer.sources] == list(range(1, len(answer.sources) + 1))
    assert llm.calls[0]["context"][0].startswith(f"[page {first.hit.start_page}, section ")  # where it is, for citing
    assert [s.cited for s in answer.sources[:2]] == [True, True]


@pytest.mark.db
def test_with_no_relevant_passage_the_model_is_not_asked(db_session, embedder, owner_id, add_paper) -> None:
    paper = add_paper("A Paper")
    llm = FakeLLM()

    answer = ask(db_session, embedder, llm, owner_id, paper, "What is the best pizza in Naples?")

    assert answer.status == "no_relevant_passages" and answer.model is None
    assert answer.sources == [] and answer.grounding.says_insufficient
    assert answer.below_threshold == 4 and "does not contain enough information" in answer.answer
    assert llm.calls == []  # no quota spent


@pytest.mark.db
def test_reference_lists_are_not_used_as_evidence(db_session, embedder, owner_id, add_paper) -> None:
    paper = add_paper("A Paper")
    target = chunks(db_session, paper)[4]
    db_session.execute(
        update(PaperChunk)
        .where(PaperChunk.paper_file_id == paper.file.id, PaperChunk.chunk_index == target.chunk_index)
        .values(section="References")
    )

    answer = ask(db_session, embedder, FakeLLM("[1]"), owner_id, paper, target.text)

    assert target.chunk_index not in {s.hit.chunk_index for s in answer.sources}


@pytest.mark.db
def test_the_context_budget_drops_the_weakest_passages_but_never_all(db_session, embedder, owner_id, add_paper) -> None:
    paper = add_paper("A Paper")
    target = chunks(db_session, paper)[5]

    tight = ask(db_session, embedder, FakeLLM("[1]"), owner_id, paper, target.text, top_k=6, min_similarity=-1, max_context_chars=1000)

    assert len(tight.sources) >= 1 and tight.passages_omitted > 0
    assert any("left out to fit the context limit" in note for note in tight.notes)


# --- not answerable ------------------------------------------------------------------------


@pytest.mark.db
def test_a_paper_that_is_not_ready_is_a_conflict_and_another_users_is_not_found(db_session, embedder, owner_id, add_paper) -> None:
    pending = add_paper("Pending", embed=False)
    with pytest.raises(ConflictError, match="still being prepared"):
        ask(db_session, embedder, FakeLLM(), owner_id, pending, "What is this about?")

    alan = user_service.ensure_user(db_session, "alan@example.org", "alan").id
    theirs = add_paper("Theirs", owner=alan)
    with pytest.raises(NotFoundError):
        ask(db_session, embedder, FakeLLM(), owner_id, theirs, "What is this about?")


@pytest.mark.db
def test_model_failures_propagate_unchanged(db_session, embedder, owner_id, add_paper) -> None:
    paper = add_paper("A Paper")
    failing = FakeLLM(error=LLMError("quota_exhausted", "Daily quota used up.", retry_after=60))

    with pytest.raises(LLMError) as raised:
        ask(db_session, embedder, failing, owner_id, paper, chunks(db_session, paper)[3].text)

    assert raised.value.code == "quota_exhausted" and raised.value.retry_after == 60


# --- grounding checks (no database) --------------------------------------------------------


@pytest.mark.parametrize(
    ("answer", "cited", "invalid", "uncited", "insufficient"),
    [
        ("Self-attention [1]. Six layers [3][1].", [1, 3], [], False, False),
        ("Shown in [Passage 2] and [context 1].", [2, 1], [], False, False),
        ("Results [1, 3] and settings [2-4].", [1, 3, 2, 4], [], False, False),
        ("A made-up source [7].", [], [7], True, False),
        ("No citations at all.", [], [], True, False),
        ("The paper does not contain enough information about cost.", [], [], False, True),
        ("The provided passages do not provide sufficient information.", [], [], False, True),
        ("It doesn't mention enough details to fully answer, but [2] gives the setup.", [2], [], False, True),
        ("Equation [0] and range [5-9999].", [], [0, 5, 6], True, False),  # ranges are capped, 0 is invalid
    ],
)
def test_check_grounding(answer, cited, invalid, uncited, insufficient) -> None:
    grounding = paper_qa.check_grounding(answer, passage_count=4)
    assert grounding.cited_numbers == cited
    assert grounding.invalid_citations[: len(invalid)] == invalid
    assert (grounding.uncited, grounding.says_insufficient) == (uncited, insufficient)


@pytest.mark.parametrize(
    ("answer", "status"),
    [
        ("Six layers [1].", "answered"),
        ("The paper does not contain enough information to fully answer, but [2] says six layers.", "partial"),
        ("The paper does not contain enough information about GPUs.", "insufficient_evidence"),
    ],
)
def test_the_status_reflects_what_the_answer_says(answer, status) -> None:
    assert paper_qa._status(paper_qa.check_grounding(answer, passage_count=3)) == status


@pytest.mark.db
def test_fabricated_and_missing_citations_are_flagged_in_notes(db_session, embedder, owner_id, add_paper) -> None:
    paper = add_paper("A Paper")
    question = chunks(db_session, paper)[3].text

    fabricated = ask(db_session, embedder, FakeLLM("True [1], invented [42]."), owner_id, paper, question)
    assert fabricated.grounding.invalid_citations == [42]
    assert any("not supplied" in note for note in fabricated.notes)

    uncited = ask(db_session, embedder, FakeLLM("Confident, but cites nothing."), owner_id, paper, question)
    assert uncited.grounding.uncited and any("cites no passages" in note for note in uncited.notes)
