"""/api/v1/activity: the user's recent activity, for the dashboard."""

from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import CurrentUser, DbSession
from app.schemas.activity import ActivityItem, ActivityList
from app.services import activity as activity_service

router = APIRouter(prefix="/activity", tags=["activity"])


@router.get("", response_model=ActivityList)
def list_activity(db: DbSession, user: CurrentUser, limit: Annotated[int, Query(ge=1, le=50)] = 6) -> ActivityList:
    """What the user did most recently, derived from their stored records."""
    rows = activity_service.list_activity(db, user.id, limit=limit)
    return ActivityList(items=[ActivityItem.model_validate(row) for row in rows])
