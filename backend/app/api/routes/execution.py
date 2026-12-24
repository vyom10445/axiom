"""Experiment execution: what can run, under which limits, and whether a worker is up (§4.20).

    GET /execution      templates, limits, worker status

Queueing and cancelling a run live with the experiment's runs (routes/experiments.py).
"""

from fastapi import APIRouter

from app.api.deps import DbSession
from app.schemas.experiments import ExecutionInfo
from app.services import experiment_execution as service

router = APIRouter(prefix="/execution", tags=["experiment lab"])


@router.get("", response_model=ExecutionInfo)
def execution_info(db: DbSession) -> ExecutionInfo:
    return ExecutionInfo.model_validate(service.execution_info(db))
