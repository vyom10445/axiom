"""/api/v1/ai-usage: how many of today's AI requests the user has left."""

from fastapi import APIRouter

from app.api.deps import CurrentUser, DbSession, SettingsDep
from app.schemas.ai_usage import AiUsageRead
from app.services import ai_usage

router = APIRouter(prefix="/ai-usage", tags=["ai usage"])


@router.get("", response_model=AiUsageRead)
def read_ai_usage(db: DbSession, user: CurrentUser, settings: SettingsDep) -> AiUsageRead:
    """Reading it costs nothing."""
    return AiUsageRead.model_validate(ai_usage.get_usage(db, user.id, settings.ai_daily_requests))
