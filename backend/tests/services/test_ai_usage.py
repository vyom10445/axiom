"""Each user's daily AI limit: what is counted, what is given back, and the race for the last one."""

import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import nullcontext
from datetime import UTC, date, datetime

import pytest
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.db.session import session_scope
from app.models import User
from app.services import ai_usage
from app.services.errors import LLMError
from tests.fakes import FakeLLM

pytestmark = pytest.mark.db

EVENING = datetime(2026, 12, 26, 23, 0, tzinfo=UTC)


@pytest.fixture
def user_id(db_session: Session) -> uuid.UUID:
    user = User(email="ada@example.org", display_name="Ada")
    db_session.add(user)
    db_session.commit()
    return user.id


def metered(db: Session, user_id: uuid.UUID, llm: FakeLLM, limit: int = 2) -> ai_usage.MeteredLLM:
    return ai_usage.MeteredLLM(llm, lambda: nullcontext(db), user_id, limit)


def used(db: Session, user_id: uuid.UUID) -> int:
    return ai_usage.get_usage(db, user_id, 2).used


def test_each_answer_counts_and_the_limit_stops_the_request_before_it_is_sent(db_session: Session, user_id: uuid.UUID) -> None:
    fake = FakeLLM()
    llm = metered(db_session, user_id, fake)
    schema = {"type": "object"}
    assert llm.generate("one", system="rules", context=["a passage"], response_schema=schema).text == "A fake answer."
    assert fake.calls[0] == {"prompt": "one", "system": "rules", "context": ["a passage"], "response_schema": schema}
    llm.generate("two")

    with pytest.raises(LLMError) as refused:
        llm.generate("three")

    assert refused.value.code == "daily_limit_reached"
    assert 0 < refused.value.retry_after <= 86_400
    assert len(fake.calls) == 2
    assert used(db_session, user_id) == 2  # a refusal isn't counted


@pytest.mark.parametrize("code", ["unavailable", "timeout", "rate_limited", "quota_exhausted", "not_configured", "invalid_request"])
def test_a_request_nobody_answered_is_given_back(db_session: Session, user_id: uuid.UUID, code: str) -> None:
    with pytest.raises(LLMError) as failed:
        metered(db_session, user_id, FakeLLM(error=LLMError(code, "No."))).generate("one")
    assert failed.value.code == code
    assert used(db_session, user_id) == 0


@pytest.mark.parametrize("code", sorted(ai_usage.SPENT))
def test_an_unusable_answer_still_spent_the_quota(db_session: Session, user_id: uuid.UUID, code: str) -> None:
    with pytest.raises(LLMError):
        metered(db_session, user_id, FakeLLM(error=LLMError(code, "No."))).generate("one")
    assert used(db_session, user_id) == 1


def test_users_and_days_are_counted_apart(db_session: Session, user_id: uuid.UUID) -> None:
    other = User(email="grace@example.org", display_name="Grace")
    db_session.add(other)
    db_session.commit()
    ai_usage.reserve(db_session, user_id, 1, now=EVENING)

    with pytest.raises(LLMError) as refused:
        ai_usage.reserve(db_session, user_id, 1, now=EVENING)
    assert refused.value.retry_after == 3600  # an hour to midnight

    ai_usage.reserve(db_session, other.id, 1, now=EVENING)
    assert ai_usage.reserve(db_session, user_id, 1, now=EVENING.replace(day=27)) == date(2026, 12, 27)


def test_a_request_is_given_back_to_the_day_it_was_taken_from(db_session: Session, user_id: uuid.UUID) -> None:
    before_midnight = ai_usage.reserve(db_session, user_id, 5, now=EVENING)
    tomorrow = EVENING.replace(day=27)
    ai_usage.reserve(db_session, user_id, 5, now=tomorrow)

    ai_usage.release(db_session, user_id, before_midnight)

    assert ai_usage.get_usage(db_session, user_id, 5, now=EVENING).used == 0
    assert ai_usage.get_usage(db_session, user_id, 5, now=tomorrow).used == 1


def test_a_lowered_limit_never_shows_a_negative_remainder(db_session: Session, user_id: uuid.UUID) -> None:
    for _ in range(3):
        ai_usage.reserve(db_session, user_id, 5, now=EVENING)
    assert ai_usage.get_usage(db_session, user_id, 1, now=EVENING).remaining == 0


def test_simultaneous_requests_cannot_pass_the_limit() -> None:
    """Real connections and real commits: a race can't be tested inside one transaction."""
    with session_scope() as db:
        user = User(email=f"race-{uuid.uuid7()}@example.org", display_name="Race")
        db.add(user)
        db.commit()
        user_id = user.id
    fake = FakeLLM()
    llm = ai_usage.MeteredLLM(fake, session_scope, user_id, 5)

    def ask(_: int) -> str:
        try:
            llm.generate("now")
        except LLMError as error:
            return error.code
        return "answered"

    try:
        with ThreadPoolExecutor(12) as pool:
            outcomes = list(pool.map(ask, range(12)))
        assert sorted(outcomes) == ["answered"] * 5 + ["daily_limit_reached"] * 7
        assert len(fake.calls) == 5
    finally:
        with session_scope() as db:
            db.execute(delete(User).where(User.id == user_id))
            db.commit()
