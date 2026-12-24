"""Experiment Lab routes: records of experiments, runs and results (§4.19).

    GET    /experiments                                  list (?workspace_id=&paper_id=)
    POST   /experiments                                  create             → 201 + Location
    GET    /experiments/{id}                             read, with runs and results
    PATCH  /experiments/{id}                             update some fields
    DELETE /experiments/{id}                             delete with its runs → 204
    POST   /experiments/{id}/runs                        record a run       → 201
    PATCH  /experiments/{id}/runs/{run_id}               update a run       (409 when finished)
    DELETE /experiments/{id}/runs/{run_id}               delete a run       → 204
    PUT    /experiments/{id}/runs/{run_id}/metrics       replace its results (409 when planned)

Nothing here executes anything: every status, time and value is the user's report.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Request, Response, status

from app.api.deps import CurrentUser, DbSession
from app.models import Experiment, ExperimentRun
from app.schemas.common import ErrorResponse
from app.schemas.experiments import (
    ExperimentCreate,
    ExperimentList,
    ExperimentRead,
    ExperimentSummary,
    ExperimentUpdate,
    MetricsReplace,
    PaperRef,
    RunCounts,
    RunCreate,
    RunRead,
    RunUpdate,
    WorkspaceRef,
)
from app.services import experiments as service

router = APIRouter(prefix="/experiments", tags=["experiment lab"])

NOT_FOUND = {status.HTTP_404_NOT_FOUND: {"model": ErrorResponse, "description": "No such experiment, run, workspace or paper"}}
CONFLICT = {status.HTTP_409_CONFLICT: {"model": ErrorResponse, "description": "Kept as recorded, or the name is taken"}}
INVALID = {status.HTTP_422_UNPROCESSABLE_CONTENT: {"model": ErrorResponse, "description": "Times that contradict each other"}}


def _links(experiment: Experiment) -> dict:
    return {
        "workspace": WorkspaceRef(id=experiment.workspace.id, name=experiment.workspace.name) if experiment.workspace else None,
        "paper": PaperRef(id=experiment.paper.id, title=experiment.paper.title) if experiment.paper else None,
    }


def run_read(run: ExperimentRun) -> RunRead:
    return RunRead(
        id=run.id,
        experiment_id=run.experiment_id,
        based_on_id=run.based_on_id,
        name=run.name,
        status=run.status,
        parameters=run.parameters,
        notes=run.notes,
        created_at=run.created_at,
        updated_at=run.updated_at,
        started_at=run.started_at,
        completed_at=run.completed_at,
        metrics=service.metric_records(run),
    )


def experiment_read(experiment: Experiment) -> ExperimentRead:
    return ExperimentRead(
        id=experiment.id,
        name=experiment.name,
        description=experiment.description,
        hypothesis=experiment.hypothesis,
        method=experiment.method,
        dataset=experiment.dataset,
        dataset_details=experiment.dataset_details,
        metrics=experiment.metrics,
        created_at=experiment.created_at,
        updated_at=experiment.updated_at,
        runs=[run_read(r) for r in experiment.runs],
        **_links(experiment),
    )


@router.get("", response_model=ExperimentList)
def list_experiments(
    db: DbSession,
    user: CurrentUser,
    workspace_id: Annotated[uuid.UUID | None, Query()] = None,
    paper_id: Annotated[uuid.UUID | None, Query()] = None,
) -> ExperimentList:
    summaries = service.list_experiments(db, user.id, workspace_id=workspace_id, paper_id=paper_id)
    return ExperimentList(
        items=[
            ExperimentSummary(
                id=s.experiment.id,
                name=s.experiment.name,
                description=s.experiment.description,
                method=s.experiment.method,
                dataset=s.experiment.dataset,
                metrics=s.experiment.metrics,
                created_at=s.experiment.created_at,
                last_activity_at=s.last_activity_at,
                runs=RunCounts(**s.runs),
                **_links(s.experiment),
            )
            for s in summaries
        ]
    )


@router.post("", status_code=status.HTTP_201_CREATED, response_model=ExperimentRead, responses=NOT_FOUND)
def create_experiment(
    body: ExperimentCreate, db: DbSession, user: CurrentUser, request: Request, response: Response
) -> ExperimentRead:
    experiment = service.create_experiment(db, user.id, body.model_dump())
    response.headers["Location"] = str(request.url_for("get_experiment", experiment_id=str(experiment.id)))
    return experiment_read(experiment)


@router.get("/{experiment_id}", response_model=ExperimentRead, responses=NOT_FOUND)
def get_experiment(experiment_id: uuid.UUID, db: DbSession, user: CurrentUser) -> ExperimentRead:
    return experiment_read(service.get_experiment(db, user.id, experiment_id))


@router.patch("/{experiment_id}", response_model=ExperimentRead, responses=NOT_FOUND)
def update_experiment(experiment_id: uuid.UUID, body: ExperimentUpdate, db: DbSession, user: CurrentUser) -> ExperimentRead:
    # exclude_unset: only what the client sent, so omitted and null stay different.
    changes = body.model_dump(exclude_unset=True)
    return experiment_read(service.update_experiment(db, user.id, experiment_id, changes))


@router.delete("/{experiment_id}", status_code=status.HTTP_204_NO_CONTENT, responses=NOT_FOUND)
def delete_experiment(experiment_id: uuid.UUID, db: DbSession, user: CurrentUser) -> None:
    service.delete_experiment(db, user.id, experiment_id)


@router.post(
    "/{experiment_id}/runs",
    status_code=status.HTTP_201_CREATED,
    response_model=RunRead,
    responses={**NOT_FOUND, **CONFLICT, **INVALID},
)
def create_run(experiment_id: uuid.UUID, body: RunCreate, db: DbSession, user: CurrentUser) -> RunRead:
    return run_read(service.create_run(db, user.id, experiment_id, body.model_dump(exclude_unset=True)))


@router.patch("/{experiment_id}/runs/{run_id}", response_model=RunRead, responses={**NOT_FOUND, **CONFLICT, **INVALID})
def update_run(experiment_id: uuid.UUID, run_id: uuid.UUID, body: RunUpdate, db: DbSession, user: CurrentUser) -> RunRead:
    changes = body.model_dump(exclude_unset=True)
    return run_read(service.update_run(db, user.id, experiment_id, run_id, changes))


@router.delete("/{experiment_id}/runs/{run_id}", status_code=status.HTTP_204_NO_CONTENT, responses=NOT_FOUND)
def delete_run(experiment_id: uuid.UUID, run_id: uuid.UUID, db: DbSession, user: CurrentUser) -> None:
    service.delete_run(db, user.id, experiment_id, run_id)


@router.put("/{experiment_id}/runs/{run_id}/metrics", response_model=RunRead, responses={**NOT_FOUND, **CONFLICT})
def replace_metrics(
    experiment_id: uuid.UUID, run_id: uuid.UUID, body: MetricsReplace, db: DbSession, user: CurrentUser
) -> RunRead:
    metrics = [m.model_dump() for m in body.metrics]
    return run_read(service.replace_metrics(db, user.id, experiment_id, run_id, metrics))
