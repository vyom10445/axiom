"""The research analysis workflow: one coordinated run over a workspace's papers (Session 4.9,
docs/ARCHITECTURE.md §6.21, AI Research Agents).

A small, explicit graph. Every node is an existing service; nothing here retrieves,
analyzes, compares or finds gaps itself:

    analyze A ─▶ analyze B ─▶ … ─▶ compare ─▶ find gaps ─▶ synthesize ─▶ done
        │ (each node, conditionally)          │                         │
        └─ skipped: its stored result is current and lettered the same, so it is reused
    any node ─✗─▶ failed  (the run stops; `resume` continues at that node)

- analyze:     services/paper_analysis.analyze_paper  (retrieval + one LLM request per paper)
- compare:     services/paper_comparison.compare_papers (one request)
- find gaps:   services/research_gaps.find_gaps         (one request; repeated limitations are one gap kind)
- synthesize:  services/research_synthesis              (one request; cites only verified statements)

**State** is the row in `research_workflows`: the papers in order and each step's state
(`pending → running → completed | skipped | failed`, times, a detail, its output and its
error). It's written at every transition, so the page shows progress, a restart loses at
most the step in flight, and `resume` re-runs only what didn't finish: an LLM request that
already succeeded is never repeated.

**Why no agent framework.** The order is fixed, and the only decisions (reuse a current
result, stop on an error) are rules in code. An LLM choosing the next tool would add
cost and unpredictability for nothing. LangGraph would express the same graph with more
machinery (ARCHITECTURE §6.21 maps its concepts to this file).

Runs as a FastAPI background task with its own sessions (`session_scope`), like PDF
extraction. One active workflow per user (each step can spend quota).
"""

import logging
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.models import GapAnalysis, Paper, PaperComparison, PaperFile, ResearchWorkflow, workspace_papers
from app.services import paper_analysis, paper_comparison, research_gaps, research_synthesis
from app.services import papers as paper_service
from app.services.embeddings import Embedder
from app.services.errors import ConflictError, InvalidRequestError, LLMError, ModelUnavailableError, NotFoundError, ServiceError
from app.services.llm import LLMClient
from app.services.workspaces import get_workspace

log = logging.getLogger(__name__)

MIN_PAPERS, MAX_PAPERS = 2, 5  # the comparison's range
# A running workflow whose last transition is older than this was interrupted (a restart).
# Longer than any one step: an LLM request with its retries takes a minute or two at most.
STALE_AFTER = timedelta(minutes=10)
LLM_STEPS = frozenset({"analyze", "compare", "find_gaps", "synthesize"})


@dataclass(frozen=True)
class Limits:
    """The services' settings, read once from Settings by the route."""

    analysis_top_k_per_aspect: int
    analysis_min_similarity: float
    analysis_max_context_chars: int
    comparison_max_context_chars: int
    gap_max_context_chars: int

    @classmethod
    def from_settings(cls, settings: Any) -> "Limits":
        return cls(
            analysis_top_k_per_aspect=settings.analysis_top_k_per_aspect,
            analysis_min_similarity=settings.analysis_min_similarity,
            analysis_max_context_chars=settings.analysis_max_context_chars,
            comparison_max_context_chars=settings.comparison_max_context_chars,
            gap_max_context_chars=settings.gap_max_context_chars,
        )


# --- starting, reading, resuming (the API side) --------------------------------------


def start_workflow(db: Session, owner_id: uuid.UUID, workspace_id: uuid.UUID, paper_ids: list[uuid.UUID], *, now: datetime | None = None) -> ResearchWorkflow:
    """A new `queued` workflow over these papers of the workspace (lettered A, B, … in order).

    Checked before anything runs, so no quota is spent on a run that can't finish: the
    papers are the user's and in the workspace, each is analyzed or ready to be, and no
    other workflow of the user is active.
    """
    now = now or datetime.now(UTC)
    if len(set(paper_ids)) != len(paper_ids) or not MIN_PAPERS <= len(paper_ids) <= MAX_PAPERS:
        raise ValueError(f"Choose {MIN_PAPERS} to {MAX_PAPERS} different papers.")
    workspace = get_workspace(db, owner_id, workspace_id)
    papers = [paper_service.get_paper(db, owner_id, pid) for pid in paper_ids]
    in_workspace = set(
        db.scalars(select(workspace_papers.c.paper_id).where(workspace_papers.c.workspace_id == workspace.id))
    )
    outside = [p.title for p in papers if p.id not in in_workspace]
    if outside:
        raise InvalidRequestError(f"Not in {workspace.name}: {'; '.join(outside)}.")
    not_ready = [p.title for p in papers if not _analyzable(db, owner_id, p)]
    if not_ready:
        raise ConflictError(
            "Not ready to analyze (still processing, or its text couldn't be extracted and indexed): " + "; ".join(not_ready) + "."
        )
    if active := _active(db, owner_id, now):
        raise ConflictError(f"Another research workflow is still running (started {active.created_at:%H:%M}). Wait for it to finish.")

    letters = research_synthesis.LETTERS
    workflow = ResearchWorkflow(
        owner_id=owner_id,
        workspace_id=workspace.id,
        paper_ids=[str(p.id) for p in papers],
        status="queued",
        steps=[_step("analyze", f"Analyze {p.title}", paper=p, letter=letters[i]) for i, p in enumerate(papers)]
        + [
            _step("compare", "Compare their findings and methods"),
            _step("find_gaps", "Find recurring limitations and gaps"),
            _step("synthesize", "Write the evidence-backed synthesis"),
        ],
        heartbeat_at=now,
    )
    db.add(workflow)
    db.commit()
    return workflow


def _step(kind: str, title: str, *, paper: Paper | None = None, letter: str | None = None) -> dict[str, Any]:
    return {
        "key": f"analyze:{paper.id}" if paper else kind,
        "kind": kind,
        "title": title,
        "paper_id": str(paper.id) if paper else None,
        "letter": letter,
        "status": "pending",
        "started_at": None,
        "completed_at": None,
        "detail": None,
        "output": None,
        "error": None,
    }


def _analyzable(db: Session, owner_id: uuid.UUID, paper: Paper) -> bool:
    analysis, stale = paper_analysis.get_analysis(db, owner_id, paper.id)
    if analysis is not None and stale is None:
        return True
    file = db.scalar(select(PaperFile).where(PaperFile.paper_id == paper.id))
    return file is not None and file.embedding_status == "completed"


def _active(db: Session, owner_id: uuid.UUID, now: datetime) -> ResearchWorkflow | None:
    candidates = db.scalars(
        select(ResearchWorkflow).where(ResearchWorkflow.owner_id == owner_id, ResearchWorkflow.status.in_(("queued", "running")))
    )
    return next((w for w in candidates if not is_interrupted(w, now)), None)


def is_interrupted(workflow: ResearchWorkflow, now: datetime | None = None) -> bool:
    """Queued or running, but nothing has happened for too long: the process running it stopped."""
    now = now or datetime.now(UTC)
    last = workflow.heartbeat_at or workflow.created_at
    return workflow.status in ("queued", "running") and last is not None and now - last > STALE_AFTER


def get_workflow(db: Session, owner_id: uuid.UUID, workflow_id: uuid.UUID) -> ResearchWorkflow:
    workflow = db.scalars(
        select(ResearchWorkflow).where(ResearchWorkflow.id == workflow_id, ResearchWorkflow.owner_id == owner_id)
    ).one_or_none()
    if workflow is None:
        raise NotFoundError("Research workflow not found.")
    return workflow


def list_workflows(db: Session, owner_id: uuid.UUID, *, workspace_id: uuid.UUID | None = None) -> list[ResearchWorkflow]:
    query = select(ResearchWorkflow).where(ResearchWorkflow.owner_id == owner_id)
    if workspace_id is not None:
        query = query.where(ResearchWorkflow.workspace_id == workspace_id)
    return list(db.scalars(query.order_by(ResearchWorkflow.created_at.desc())))


def delete_workflow(db: Session, owner_id: uuid.UUID, workflow_id: uuid.UUID) -> None:
    """Delete the run. The analyses, comparison and gap analysis it made stay (they're the services' records)."""
    db.delete(get_workflow(db, owner_id, workflow_id))
    db.commit()


def resume_workflow(db: Session, owner_id: uuid.UUID, workflow_id: uuid.UUID, *, now: datetime | None = None) -> ResearchWorkflow:
    """Queue a failed or interrupted run again. Finished steps are kept; the failed (or
    interrupted) step is pending again, so only what didn't finish runs."""
    now = now or datetime.now(UTC)
    workflow = get_workflow(db, owner_id, workflow_id)
    if workflow.status == "completed":
        raise ConflictError("This workflow is complete. Start a new one to run it again.")
    if workflow.status in ("queued", "running") and not is_interrupted(workflow, now):
        raise ConflictError("This workflow is still running.")
    if (active := _active(db, owner_id, now)) and active.id != workflow.id:
        raise ConflictError("Another research workflow is still running. Wait for it to finish.")
    workflow.steps = [
        {**s, "status": "pending", "error": None, "started_at": None} if s["status"] in ("failed", "running") else s
        for s in workflow.steps
    ]
    workflow.status = "queued"
    workflow.heartbeat_at = now
    workflow.completed_at = None
    db.commit()
    return workflow


# --- running (the background side) ----------------------------------------------------


class _Context:
    """What the nodes need: the services' dependencies and the papers in order."""

    def __init__(self, db: Session, embedder: Embedder, llm: LLMClient, limits: Limits, workflow: ResearchWorkflow) -> None:
        self.db = db
        self.embedder = embedder
        self.llm = llm
        self.limits = limits
        self.workflow = workflow
        self.owner_id = workflow.owner_id
        self.paper_ids = [uuid.UUID(p) for p in workflow.paper_ids]


# A node's result: (status, detail, output); status is "completed" or "skipped".
NodeResult = tuple[str, str, dict[str, Any] | None]


def _analyze(ctx: _Context, step: dict[str, Any]) -> NodeResult:
    paper_id = uuid.UUID(step["paper_id"])
    analysis, stale = paper_analysis.get_analysis(ctx.db, ctx.owner_id, paper_id)
    if analysis is not None and stale is None:
        return "skipped", f"Its analysis from {analysis.generated_at:%b %d, %Y} is current, so it was reused.", {"analysis_id": str(analysis.id)}
    analysis = paper_analysis.analyze_paper(
        ctx.db, ctx.embedder, ctx.llm, ctx.owner_id, paper_id,
        top_k_per_aspect=ctx.limits.analysis_top_k_per_aspect,
        min_similarity=ctx.limits.analysis_min_similarity,
        max_context_chars=ctx.limits.analysis_max_context_chars,
    )  # fmt: skip
    found = sum(1 for s in analysis.result["sections"] for i in s["items"] if i["status"] != "unsupported")
    reason = "Analyzed again: its analysis was out of date" if stale else "Analyzed"
    return "completed", f"{reason}, from {len(analysis.passages)} retrieved passages ({found} supported items).", {"analysis_id": str(analysis.id)}


def _lettered_like(record: PaperComparison | GapAnalysis, paper_ids: list[uuid.UUID]) -> bool:
    return [uuid.UUID(p["paper_id"]) for p in record.result["papers"]] == paper_ids


def _compare(ctx: _Context, step: dict[str, Any]) -> NodeResult:
    paper_set = ",".join(sorted(str(p) for p in ctx.paper_ids))
    stored = ctx.db.scalars(
        select(PaperComparison).where(PaperComparison.owner_id == ctx.owner_id, PaperComparison.paper_set == paper_set)
    ).one_or_none()
    if stored is not None and paper_comparison.get_comparison(ctx.db, ctx.owner_id, stored.id)[1] is None and _lettered_like(stored, ctx.paper_ids):
        ctx.workflow.comparison_id = stored.id
        return "skipped", f"The comparison of these papers from {stored.generated_at:%b %d, %Y} is current, so it was reused.", {"comparison_id": str(stored.id)}
    comparison = paper_comparison.compare_papers(
        ctx.db, ctx.llm, ctx.owner_id, ctx.paper_ids, max_context_chars=ctx.limits.comparison_max_context_chars
    )
    ctx.workflow.comparison_id = comparison.id
    statements = [s for d in comparison.result["dimensions"] for s in d["statements"]]
    kept = sum(1 for s in statements if s["status"] != "unsupported")
    return "completed", f"Compared: {kept} supported statements ({len(statements) - kept} rejected by the checks).", {"comparison_id": str(comparison.id)}


def _find_gaps(ctx: _Context, step: dict[str, Any]) -> NodeResult:
    paper_set = ",".join(sorted(str(p) for p in ctx.paper_ids))
    stored = ctx.db.scalars(
        select(GapAnalysis).where(GapAnalysis.owner_id == ctx.owner_id, GapAnalysis.paper_set == paper_set)
    ).one_or_none()
    if stored is not None and research_gaps.get_gap_analysis(ctx.db, ctx.owner_id, stored.id)[1] is None and _lettered_like(stored, ctx.paper_ids):
        ctx.workflow.gap_analysis_id = stored.id
        return "skipped", f"The gap analysis of these papers from {stored.generated_at:%b %d, %Y} is current, so it was reused.", {"gap_analysis_id": str(stored.id)}
    gaps = research_gaps.find_gaps(ctx.db, ctx.llm, ctx.owner_id, paper_ids=ctx.paper_ids, max_context_chars=ctx.limits.gap_max_context_chars)
    ctx.workflow.gap_analysis_id = gaps.id
    kept = [g for g in gaps.result["gaps"] if g["status"] != "unsupported"]
    repeated = sum(1 for g in kept if g["kind"] == "repeated_limitation")
    return "completed", f"Found {len(kept)} possible gaps, {repeated} of them repeated limitations ({len(gaps.result['gaps']) - len(kept)} rejected).", {"gap_analysis_id": str(gaps.id)}


def _synthesize(ctx: _Context, step: dict[str, Any]) -> NodeResult:
    workflow = ctx.workflow
    comparison = ctx.db.get(PaperComparison, workflow.comparison_id) if workflow.comparison_id else None
    gaps = ctx.db.get(GapAnalysis, workflow.gap_analysis_id) if workflow.gap_analysis_id else None
    if comparison is None or gaps is None:
        # Deleted since its step ran: run that step again rather than synthesize without it.
        raise ConflictError("The comparison or gap analysis this workflow used was deleted. Start a new workflow.")
    papers, analyses = [], {}
    for letter, paper_id in zip(research_synthesis.LETTERS, ctx.paper_ids, strict=False):
        paper = paper_service.get_paper(ctx.db, ctx.owner_id, paper_id)
        papers.append(research_synthesis.WorkflowPaper(letter, paper.id, paper.title, paper.publication_year))
        analysis, _ = paper_analysis.get_analysis(ctx.db, ctx.owner_id, paper_id)
        if analysis is not None:
            analyses[paper_id] = analysis
    evidence = research_synthesis.build_evidence(papers, analyses, comparison, gaps)
    result, response = research_synthesis.synthesize(ctx.llm, evidence)
    result["sources"] = {"comparison_id": str(comparison.id), "gap_analysis_id": str(gaps.id)}
    workflow.result = result
    workflow.synthesizer_version = research_synthesis.SYNTHESIZER_VERSION
    if response is not None:
        workflow.model, workflow.input_tokens, workflow.output_tokens = response.model, response.input_tokens, response.output_tokens
    coverage = result["coverage"]
    if response is None:
        return "completed", "Nothing passed the earlier checks, so there was nothing to synthesize (no request).", None
    return (
        "completed",
        f"Wrote {coverage['sentences'] - coverage['unsupported_sentences']} supported sentences from "
        f"{coverage['statements_supplied']} verified statements ({coverage['unsupported_sentences']} set aside).",
        None,
    )


# The graph's nodes, by step kind. The edges are the steps' order; each node's conditional
# branch (skip when a current result exists) is inside it.
NODES: dict[str, Callable[[_Context, dict[str, Any]], NodeResult]] = {
    "analyze": _analyze,
    "compare": _compare,
    "find_gaps": _find_gaps,
    "synthesize": _synthesize,
}


def next_step(steps: list[dict[str, Any]]) -> int | None:
    """The transition function: the first step that hasn't finished, or None (the end)."""
    return next((i for i, s in enumerate(steps) if s["status"] in ("pending", "running", "failed")), None)


def _with_step(workflow: ResearchWorkflow, index: int, **changes: Any) -> None:
    # JSONB isn't change-tracked in place: assign a new list.
    workflow.steps = [{**s, **changes} if i == index else s for i, s in enumerate(workflow.steps)]


def run_workflow(session_scope: Callable[..., Any], embedder: Embedder, llm: LLMClient, limits: Limits, workflow_id: uuid.UUID) -> str:
    """Walk the graph until the end or a failure. Returns the final status ("gone" if deleted,
    "skipped" if another runner has it)."""
    with session_scope() as db:
        claimed = db.execute(
            update(ResearchWorkflow)
            .where(ResearchWorkflow.id == workflow_id, ResearchWorkflow.status == "queued")
            .values(status="running", heartbeat_at=func.now(), started_at=func.coalesce(ResearchWorkflow.started_at, func.now()))
        ).rowcount
        db.commit()
    if not claimed:
        return "skipped"

    while True:
        with session_scope() as db:
            workflow = db.get(ResearchWorkflow, workflow_id)
            if workflow is None:
                return "gone"
            index = next_step(workflow.steps)
            if index is None:
                workflow.status, workflow.completed_at, workflow.heartbeat_at = "completed", datetime.now(UTC), datetime.now(UTC)
                db.commit()
                return "completed"
            step = workflow.steps[index]
            _with_step(workflow, index, status="running", started_at=datetime.now(UTC).isoformat(), error=None)
            workflow.heartbeat_at = datetime.now(UTC)
            db.commit()

        with session_scope() as db:
            workflow = db.get(ResearchWorkflow, workflow_id)
            if workflow is None:
                return "gone"
            try:
                status, detail, output = NODES[step["kind"]](_Context(db, embedder, llm, limits, workflow), step)
            except (LLMError, ConflictError, NotFoundError, InvalidRequestError, ModelUnavailableError, ServiceError, ValueError) as error:
                return _fail(db, workflow_id, index, _error(error))
            except Exception:
                log.exception("research workflow %s: step %s failed", workflow_id, step["key"])
                return _fail(db, workflow_id, index, {"code": "internal", "message": "Something went wrong in this step. It can be resumed."})
            _with_step(workflow, index, status=status, detail=detail, output=output, completed_at=datetime.now(UTC).isoformat())
            workflow.heartbeat_at = datetime.now(UTC)
            db.commit()


def _error(error: Exception) -> dict[str, Any]:
    code = getattr(error, "code", None) or type(error).__name__.removesuffix("Error").lower()
    retry_after = getattr(error, "retry_after", None)
    return {"code": code, "message": str(error), **({"retry_after": retry_after} if retry_after else {})}


def _fail(db: Session, workflow_id: uuid.UUID, index: int, error: dict[str, Any]) -> str:
    db.rollback()  # whatever the failed service had half-written
    workflow = db.get(ResearchWorkflow, workflow_id)
    if workflow is None:
        return "gone"
    _with_step(workflow, index, status="failed", error=error, completed_at=datetime.now(UTC).isoformat())
    workflow.status, workflow.heartbeat_at = "failed", datetime.now(UTC)
    db.commit()
    return "failed"


def llm_requests(workflow: ResearchWorkflow) -> int:
    """LLM requests this run made: each step that completed (a skipped step reused a result)."""
    made = sum(1 for s in workflow.steps if s["kind"] in LLM_STEPS and s["status"] == "completed" and s["kind"] != "synthesize")
    return made + (1 if workflow.model else 0)
