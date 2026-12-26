"""API contract of GET /ai-usage."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict


class AiUsageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    limit: int
    used: int
    remaining: int
    resets_at: datetime
