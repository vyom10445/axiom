"""Response schemas for /api/v1/activity (the dashboard's recent activity)."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

ActivityKind = Literal[
    "paper_added",
    "workspace_created",
    "paper_analyzed",
    "papers_compared",
    "gaps_found",
    "experiment_created",
    "run_completed",
    "synthesis_completed",
]


class ActivityItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    kind: ActivityKind
    # The record to open: the paper, workspace, comparison, gap analysis, experiment or workflow.
    id: uuid.UUID
    title: str | None  # None where the record has no name (comparisons, gap analyses, a deleted workspace)
    at: datetime


class ActivityList(BaseModel):
    items: list[ActivityItem]  # newest first
