"""GET /api/v1/activity: entries come from stored records, newest first, and only the user's own."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.dev_identity import DEV_USER_HEADER
from app.models import (
    Experiment,
    ExperimentRun,
    GapAnalysis,
    Paper,
    PaperAnalysis,
    PaperComparison,
    ResearchWorkflow,
    User,
    Workspace,
)

URL = "/api/v1/activity"
START = datetime(2026, 1, 1, tzinfo=UTC)


def user() -> dict[str, str]:
    return {DEV_USER_HEADER: f"act-{uuid.uuid4().hex[:12]}@example.org"}


def at(hour: int) -> datetime:
    return START + timedelta(hours=hour)


def fill(db: Session, email: str) -> dict[str, uuid.UUID]:
    """One record of every kind, an hour apart, plus unfinished ones that must not appear."""
    owner = db.scalars(select(User.id).where(User.email == email)).one()
    paper = Paper(owner_id=owner, title="Attention", created_at=at(1))
    workspace = Workspace(owner_id=owner, name="Thesis", created_at=at(2))
    experiment = Experiment(owner_id=owner, name="Warmup", created_at=at(6))
    db.add_all([paper, workspace, experiment])
    db.flush()
    made = {"model": "m", "result": {}}
    comparison = PaperComparison(owner_id=owner, paper_set="a", comparator_version=1, passages={}, generated_at=at(4), **made)
    gaps = GapAnalysis(owner_id=owner, paper_set="a", finder_version=1, passages={}, generated_at=at(5), **made)
    workflow = ResearchWorkflow(
        owner_id=owner, workspace_id=workspace.id, paper_ids=[], steps=[], status="completed", result={}, started_at=at(7), completed_at=at(8)
    )
    db.add_all([
        PaperAnalysis(paper_id=paper.id, owner_id=owner, analyzer_version=1, embedding_model="e", passages=[], generated_at=at(3), **made),
        comparison, gaps, workflow,
        ResearchWorkflow(owner_id=owner, paper_ids=[], steps=[], status="failed", started_at=at(7), completed_at=at(9)),
        ExperimentRun(experiment_id=experiment.id, name="Run 1", status="completed", started_at=at(6), completed_at=at(7)),
        ExperimentRun(experiment_id=experiment.id, name="Run 2", status="failed", started_at=at(6), completed_at=at(9)),
        ExperimentRun(experiment_id=experiment.id, name="Run 3"),
    ])  # fmt: skip
    db.flush()
    return {
        "paper": paper.id, "workspace": workspace.id, "experiment": experiment.id,
        "comparison": comparison.id, "gaps": gaps.id, "workflow": workflow.id,
    }  # fmt: skip


@pytest.mark.db
def test_a_new_user_has_no_activity(db_client: TestClient) -> None:
    assert db_client.get(URL, headers=user()).json() == {"items": []}


@pytest.mark.db
def test_every_kind_of_record_appears_newest_first(db_client: TestClient, db_session: Session) -> None:
    me = user()
    db_client.get(URL, headers=me)  # creates the user
    ids = fill(db_session, me[DEV_USER_HEADER])

    items = db_client.get(URL, params={"limit": 50}, headers=me).json()["items"]
    assert [(i["kind"], i["id"], i["title"]) for i in items] == [
        ("synthesis_completed", str(ids["workflow"]), "Thesis"),
        ("run_completed", str(ids["experiment"]), "Warmup"),
        ("experiment_created", str(ids["experiment"]), "Warmup"),
        ("gaps_found", str(ids["gaps"]), None),
        ("papers_compared", str(ids["comparison"]), None),
        ("paper_analyzed", str(ids["paper"]), "Attention"),
        ("workspace_created", str(ids["workspace"]), "Thesis"),
        ("paper_added", str(ids["paper"]), "Attention"),
    ]
    newest = db_client.get(URL, params={"limit": 2}, headers=me).json()["items"]
    assert newest == items[:2]


@pytest.mark.db
def test_another_users_activity_is_never_shown(db_client: TestClient, db_session: Session) -> None:
    other = user()
    db_client.get(URL, headers=other)
    fill(db_session, other[DEV_USER_HEADER])
    assert db_client.get(URL, headers=user()).json() == {"items": []}


@pytest.mark.db
@pytest.mark.parametrize("limit", [0, 51])
def test_the_limit_is_bounded(db_client: TestClient, limit: int) -> None:
    assert db_client.get(URL, params={"limit": limit}, headers=user()).status_code == 422
