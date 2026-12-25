"""Password hashing, attempt limits, and the terminal's account commands."""

import uuid

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.commands import account
from app.models import UserSession, Workspace
from app.schemas import auth as auth_schemas
from app.services import auth, passwords, throttle, users
from app.services.errors import (
    ConflictError,
    InvalidCredentialsError,
    InvalidRequestError,
    NotFoundError,
    NotSignedInError,
    TooManyAttemptsError,
)

PASSWORD = "correct horse battery"


def test_equal_passwords_get_different_hashes() -> None:
    first, second = passwords.hash_password(PASSWORD), passwords.hash_password(PASSWORD)
    assert first != second and first.startswith("$argon2id$")
    assert passwords.verify_password(PASSWORD, first) and passwords.verify_password(PASSWORD, second)
    assert not passwords.verify_password(PASSWORD + " ", first)


def test_the_same_password_typed_on_another_keyboard_matches() -> None:
    assert passwords.verify_password("cafe\u0301 au lait, please", passwords.hash_password("caf\u00e9 au lait, please"))


def test_without_a_hash_nothing_matches_but_the_work_is_done(monkeypatch: pytest.MonkeyPatch) -> None:
    checked = []

    class Spy:
        def verify(self, stored: str, password: str) -> bool:
            checked.append(stored)
            return True

    decoy = passwords._decoy()
    monkeypatch.setattr(passwords, "_hasher", Spy())
    assert passwords.verify_password("anything", None) is False  # even if the decoy matched
    assert checked == [decoy]


def test_a_damaged_hash_is_a_failed_sign_in_not_a_crash() -> None:
    assert not passwords.verify_password(PASSWORD, "not a hash")


def test_the_schema_and_the_service_agree_on_password_length() -> None:
    assert (auth_schemas.MIN_LENGTH, auth_schemas.MAX_LENGTH) == (passwords.MIN_LENGTH, passwords.MAX_LENGTH)


def test_the_throttle_is_a_sliding_window_per_key() -> None:
    now = [0.0]
    limits = throttle.Throttle(clock=lambda: now[0])
    for second in (0, 10, 20):
        now[0] = second
        limits.attempt("a", limit=3, window=60)
    with pytest.raises(TooManyAttemptsError) as refused:
        limits.attempt("a", limit=3, window=60)
    assert refused.value.retry_after == 40 and "1 minute." in refused.value.message
    limits.attempt("b", limit=3, window=60)
    now[0] = 60  # the first attempt has left the window
    limits.attempt("a", limit=3, window=60)
    with pytest.raises(TooManyAttemptsError):
        limits.attempt("a", limit=3, window=60)
    limits.forgive("a")
    limits.attempt("a", limit=3, window=60)
    limits.forgive("never seen")


def test_the_throttle_forgets_expired_keys(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(throttle, "PRUNE_ABOVE", 5)
    now = [0.0]
    limits = throttle.Throttle(clock=lambda: now[0])
    for n in range(6):
        limits.attempt(str(n), limit=1, window=60)
    now[0] = 61
    limits.attempt("new", limit=1, window=60)
    assert set(limits._attempts) == {"new"}


@pytest.mark.db
def test_claiming_keeps_the_id_and_the_records(db_session: Session) -> None:
    local = users.ensure_user(db_session, "dev@axiom.local", "dev")
    db_session.add(Workspace(owner_id=local.id, name="Reading group"))
    db_session.commit()
    claimed = auth.claim_account(
        db_session, from_email="dev@axiom.local", email="Ada@Example.org", display_name="Ada", password=PASSWORD
    )
    assert (claimed.id, claimed.email, claimed.display_name) == (local.id, "ada@example.org", "Ada")
    user, _ = auth.sign_in(db_session, email="ada@example.org", password=PASSWORD)
    assert db_session.scalars(select(Workspace.name).where(Workspace.owner_id == user.id)).all() == ["Reading group"]
    with pytest.raises(NotFoundError):  # the local user is gone: it can't be claimed twice
        auth.claim_account(db_session, from_email="dev@axiom.local", email="x@example.org", display_name="X", password=PASSWORD)
    with pytest.raises(ConflictError):  # nor can a real account be taken over
        auth.claim_account(db_session, from_email="ada@example.org", email="x@example.org", display_name="X", password=PASSWORD)


@pytest.mark.db
def test_claiming_refuses_an_email_that_has_an_account(db_session: Session) -> None:
    users.ensure_user(db_session, "dev@axiom.local", "dev")
    auth.sign_up(db_session, email="ada@example.org", display_name="Ada", password=PASSWORD)
    with pytest.raises(ConflictError):
        auth.claim_account(db_session, from_email="dev@axiom.local", email="ada@example.org", display_name="A", password=PASSWORD)


@pytest.mark.db
def test_a_new_password_signs_out_every_browser(db_session: Session) -> None:
    user, token = auth.sign_up(db_session, email="ada@example.org", display_name="Ada", password=PASSWORD)
    auth.sign_in(db_session, email="ada@example.org", password=PASSWORD)
    assert len(db_session.scalars(select(UserSession).where(UserSession.user_id == user.id)).all()) == 2
    with pytest.raises(InvalidRequestError):
        auth.set_password(db_session, email="ada@example.org", password="short")
    auth.set_password(db_session, email="ada@example.org", password="another long password")
    with pytest.raises(NotSignedInError):
        auth.user_for_token(db_session, token)
    with pytest.raises(InvalidCredentialsError):
        auth.sign_in(db_session, email="ada@example.org", password=PASSWORD)
    with pytest.raises(NotFoundError):
        auth.set_password(db_session, email=f"{uuid.uuid4().hex}@example.org", password=PASSWORD)


@pytest.mark.db
def test_the_claim_command(db_session: Session, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    from contextlib import nullcontext

    users.ensure_user(db_session, "dev@axiom.local", "dev")
    monkeypatch.setattr(account, "session_scope", lambda: nullcontext(db_session))
    monkeypatch.setattr("sys.stdin.isatty", lambda: True, raising=False)

    def answer(email: str, *typed: str) -> None:
        lines, hidden = iter([email, "Ada"]), iter(typed)
        monkeypatch.setattr("builtins.input", lambda _: next(lines))
        monkeypatch.setattr("getpass.getpass", lambda _: next(hidden))

    answer("nonsense", "tiny", "tiny")
    assert account.main(["claim"]) == 1
    errors = capsys.readouterr().err
    assert "email:" in errors and "password:" in errors and "tiny" not in errors
    answer("ada@example.org", PASSWORD, "something else")
    with pytest.raises(SystemExit, match="don't match"):
        account.main(["claim"])
    answer("ada@example.org", PASSWORD, PASSWORD)
    assert account.main(["claim"]) == 0
    out = capsys.readouterr().out
    assert "ada@example.org" in out and PASSWORD not in out
