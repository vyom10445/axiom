"""The research analysis workflow (AI Research Agents, §4.21).

    GET    /research-workflows?workspace_id=      list, newest first
    POST   /research-workflows                    start over 2–5 papers of a workspace → 202
    GET    /research-workflows/{id}               its steps and, once complete, the synthesis
    POST   /research-workflows/{id}/resume        continue a failed or interrupted run → 202
    DELETE /research-workflows/{id}               delete the run (its analyses, comparison, gaps stay) → 204

The run happens in a background task with its own sessions; the page polls GET.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Query, Response, status
from sqlalchemy import select

from app.api.deps import CurrentUser, DbSession, EmbedderDep, LLMDep, SessionScopeDep, SettingsDep
from app.models import Paper, ResearchWorkflow, Workspace
from app.schemas.common import ErrorResponse
from app.schemas.research_workflows import WorkflowCreate, WorkflowList, WorkflowPaper, WorkflowRead, WorkflowSummary, WorkspaceRef
from app.services import research_workflow as service
from app.services.errors import InvalidRequestError

router = APIRouter(prefix="/research-workflows", tags=["ai research agents"])


def _error(description: str) -> dict:
    return {"model": ErrorResponse, "description": description}


@router.get("", response_model=WorkflowList)
def list_workflows(db: DbSession, user: CurrentUser, workspace_id: Annotated[uuid.UUID | None, Query()] = None) -> WorkflowList:
    return WorkflowList(items=[_summary(db, w) for w in service.list_workflows(db, user.id, workspace_id=workspace_id)])


@router.post(
    "",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=WorkflowRead,
    responses={
        status.HTTP_404_NOT_FOUND: _error("The workspace or a paper isn't the user's"),
        status.HTTP_409_CONFLICT: _error("A paper isn't ready to analyze, or another workflow is running"),
        status.HTTP_422_UNPROCESSABLE_CONTENT: _error("A paper isn't in the workspace, or a paper is listed twice"),
    },
)
def start_workflow(
    body: WorkflowCreate,
    db: DbSession,
    user: CurrentUser,
    settings: SettingsDep,
    session_scope: SessionScopeDep,
    embedder: EmbedderDep,
    llm: LLMDep,
    background_tasks: BackgroundTasks,
) -> WorkflowRead:
    try:
        workflow = service.start_workflow(db, user.id, body.workspace_id, body.paper_ids)
    except ValueError as error:
        raise InvalidRequestError(str(error)) from error
    background_tasks.add_task(service.run_workflow, session_scope, embedder, llm, service.Limits.from_settings(settings), workflow.id)
    return _read(db, workflow)


@router.get("/{workflow_id}", response_model=WorkflowRead, responses={status.HTTP_404_NOT_FOUND: _error("No such workflow")})
def get_workflow(workflow_id: uuid.UUID, db: DbSession, user: CurrentUser) -> WorkflowRead:
    return _read(db, service.get_workflow(db, user.id, workflow_id))


@router.post(
    "/{workflow_id}/resume",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=WorkflowRead,
    responses={status.HTTP_404_NOT_FOUND: _error("No such workflow"), status.HTTP_409_CONFLICT: _error("Complete, or still running")},
)
def resume_workflow(
    workflow_id: uuid.UUID,
    db: DbSession,
    user: CurrentUser,
    settings: SettingsDep,
    session_scope: SessionScopeDep,
    embedder: EmbedderDep,
    llm: LLMDep,
    background_tasks: BackgroundTasks,
) -> WorkflowRead:
    workflow = service.resume_workflow(db, user.id, workflow_id)
    background_tasks.add_task(service.run_workflow, session_scope, embedder, llm, service.Limits.from_settings(settings), workflow.id)
    return _read(db, workflow)


@router.delete("/{workflow_id}", status_code=status.HTTP_204_NO_CONTENT, responses={status.HTTP_404_NOT_FOUND: _error("No such workflow")})
def delete_workflow(workflow_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Response:
    service.delete_workflow(db, user.id, workflow_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _summary(db, w: ResearchWorkflow) -> WorkflowSummary:
    return WorkflowSummary(**_summary_fields(db, w))


def _summary_fields(db, w: ResearchWorkflow) -> dict:
    ids = [uuid.UUID(p) for p in w.paper_ids]
    titles = dict(db.execute(select(Paper.id, Paper.title).where(Paper.id.in_(ids), Paper.owner_id == w.owner_id)).all())
    workspace = db.get(Workspace, w.workspace_id) if w.workspace_id else None
    current = next((s for s in w.steps if s["status"] in ("running", "failed")), None)
    return {
        "id": w.id,
        "workspace": WorkspaceRef(id=workspace.id, name=workspace.name) if workspace else None,
        "papers": [
            WorkflowPaper(letter="ABCDE"[i], paper_id=pid, title=titles.get(pid, "(deleted)")) for i, pid in enumerate(ids)
        ],
        "status": w.status,
        "interrupted": service.is_interrupted(w),
        "current_step": current["title"] if current else None,
        "steps_done": sum(1 for s in w.steps if s["status"] in ("completed", "skipped")),
        "steps_total": len(w.steps),
        "llm_requests": service.llm_requests(w),
        "created_at": w.created_at,
        "started_at": w.started_at,
        "completed_at": w.completed_at,
    }


def _read(db, w: ResearchWorkflow) -> WorkflowRead:
    return WorkflowRead(
        **_summary_fields(db, w),
        steps=w.steps,
        comparison_id=w.comparison_id,
        gap_analysis_id=w.gap_analysis_id,
        synthesis=w.result,
        model=w.model,
        synthesizer_version=w.synthesizer_version,
    )
