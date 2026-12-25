"""Recent activity, read from the records themselves.

There is no event log: each kind of activity is a row that already exists and the time it
already carries. So the list can't disagree with the data, and it has limits worth
knowing: deleting a record removes its entry, running an analysis again moves its entry
instead of adding one, and what isn't stored (reading, questions) doesn't appear.
"""

import uuid
from collections.abc import Sequence
from typing import Any

from sqlalchemy import ColumnElement, Row, Text, cast, literal, null, select, union_all
from sqlalchemy.orm import Session

from app.models import (
    Experiment,
    ExperimentRun,
    GapAnalysis,
    Paper,
    PaperAnalysis,
    PaperComparison,
    ResearchWorkflow,
    Workspace,
)


def list_activity(db: Session, owner_id: uuid.UUID, *, limit: int) -> Sequence[Row[Any]]:
    """The user's latest activity, newest first, as rows of (kind, id, title, at)."""

    def entry(kind: str, id_: Any, title: Any, at: Any) -> list[ColumnElement[Any]]:
        return [literal(kind).label("kind"), id_.label("id"), cast(title, Text).label("title"), at.label("at")]

    entries = union_all(
        select(*entry("paper_added", Paper.id, Paper.title, Paper.created_at)).where(Paper.owner_id == owner_id),
        select(*entry("workspace_created", Workspace.id, Workspace.name, Workspace.created_at)).where(
            Workspace.owner_id == owner_id
        ),
        select(*entry("paper_analyzed", Paper.id, Paper.title, PaperAnalysis.generated_at))
        .join(PaperAnalysis, PaperAnalysis.paper_id == Paper.id)
        .where(PaperAnalysis.owner_id == owner_id),
        select(*entry("papers_compared", PaperComparison.id, null(), PaperComparison.generated_at)).where(
            PaperComparison.owner_id == owner_id
        ),
        select(*entry("gaps_found", GapAnalysis.id, null(), GapAnalysis.generated_at)).where(
            GapAnalysis.owner_id == owner_id
        ),
        select(*entry("experiment_created", Experiment.id, Experiment.name, Experiment.created_at)).where(
            Experiment.owner_id == owner_id
        ),
        select(*entry("run_completed", Experiment.id, Experiment.name, ExperimentRun.completed_at))
        .join(ExperimentRun, ExperimentRun.experiment_id == Experiment.id)
        .where(Experiment.owner_id == owner_id, ExperimentRun.status == "completed", ExperimentRun.completed_at.is_not(None)),
        select(*entry("synthesis_completed", ResearchWorkflow.id, Workspace.name, ResearchWorkflow.completed_at))
        .outerjoin(Workspace, Workspace.id == ResearchWorkflow.workspace_id)
        .where(
            ResearchWorkflow.owner_id == owner_id,
            ResearchWorkflow.status == "completed",
            ResearchWorkflow.completed_at.is_not(None),
        ),
    ).subquery()
    # UUIDv7 ids sort by creation, which settles equal times.
    return db.execute(select(entries).order_by(entries.c.at.desc(), entries.c.id.desc()).limit(limit)).all()
