"""Each user's daily share of the AI quota (docs/ARCHITECTURE.md §4.25).

Every account spends the same Gemini quota, so without a limit one person could use up
everyone's day. `MeteredLLM` wraps the real client for one user and counts at the only
place a request can leave from, so no feature can forget to:

    route ─▶ service ─▶ MeteredLLM.generate ─▶ reserve ─▶ GeminiClient.generate
                              limit reached: LLMError("daily_limit_reached"), nothing is sent
                              the model never answered: release, the request is given back

Reserve first, then call: counting afterwards would let someone send many requests at once
while the count still says none.
"""

import uuid
from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import AiUsage
from app.services.errors import LLMError
from app.services.llm import LLMClient, LLMResponse

# The model did its work and the answer was unusable: the quota is spent. After any other
# failure (an outage, Google's own limits, a bad key) nobody answered, so it isn't counted.
SPENT = {"blocked", "empty_response", "bad_response"}


@dataclass(frozen=True)
class Usage:
    limit: int
    used: int
    resets_at: datetime

    @property
    def remaining(self) -> int:
        return max(0, self.limit - self.used)  # the limit may have been lowered since


def _resets_at(day: date) -> datetime:
    return datetime.combine(day + timedelta(days=1), time(), UTC)


def get_usage(db: Session, user_id: uuid.UUID, limit: int, *, now: datetime | None = None) -> Usage:
    day = (now or datetime.now(UTC)).date()
    used = db.scalar(select(AiUsage.requests).where(AiUsage.user_id == user_id, AiUsage.day == day))
    return Usage(limit=limit, used=used or 0, resets_at=_resets_at(day))


def reserve(db: Session, user_id: uuid.UUID, limit: int, *, now: datetime | None = None) -> date:
    """Count one request, or raise if the day's are used up. Returns the day it counts for.

    One statement does the check and the increment. Reading the count and then writing it
    would let two requests both read 19 of 20 and both go through.
    """
    now = now or datetime.now(UTC)
    day = now.date()
    counted = db.scalar(
        insert(AiUsage)
        .values(user_id=user_id, day=day, requests=1)
        .on_conflict_do_update(
            index_elements=[AiUsage.user_id, AiUsage.day],
            set_={"requests": AiUsage.requests + 1},
            where=AiUsage.requests < limit,
        )
        .returning(AiUsage.requests)
    )
    db.commit()
    if counted is None:  # the WHERE didn't hold: nothing was written
        raise LLMError(
            "daily_limit_reached",
            f"You've used today's {limit} AI requests. You get {limit} more at midnight UTC.",
            retry_after=(_resets_at(day) - now).total_seconds(),
        )
    return day


def release(db: Session, user_id: uuid.UUID, day: date) -> None:
    """Give back a reserved request (to the day it was taken from)."""
    db.execute(
        update(AiUsage)
        .where(AiUsage.user_id == user_id, AiUsage.day == day, AiUsage.requests > 0)
        .values(requests=AiUsage.requests - 1)
    )
    db.commit()


class MeteredLLM:
    """An LLMClient that spends one user's daily requests.

    It opens its own short sessions: the count must survive when the feature's transaction is
    rolled back, and no transaction of its own stays open during the model's 5 to 30 seconds.
    """

    def __init__(
        self, inner: LLMClient, session_scope: Callable[[], AbstractContextManager[Session]], user_id: uuid.UUID, limit: int
    ) -> None:
        self._inner = inner
        self._session_scope = session_scope
        self._user_id = user_id
        self._limit = limit
        self.provider = inner.provider
        self.model = inner.model

    @property
    def configured(self) -> bool:
        return self._inner.configured

    def generate(
        self,
        prompt: str,
        *,
        system: str | None = None,
        context: Sequence[str] = (),
        temperature: float | None = None,
        max_output_tokens: int | None = None,
        response_schema: dict[str, Any] | None = None,
    ) -> LLMResponse:
        with self._session_scope() as db:
            day = reserve(db, self._user_id, self._limit)
        try:
            return self._inner.generate(
                prompt,
                system=system,
                context=context,
                temperature=temperature,
                max_output_tokens=max_output_tokens,
                response_schema=response_schema,
            )
        except LLMError as error:
            if error.code not in SPENT:
                with self._session_scope() as db:
                    release(db, self._user_id, day)
            raise
