"""Authentication: accounts, passwords and sessions. Knows nothing of HTTP or cookies.

    sign_up / sign_in   → (user, token)   the token goes to the browser and is not stored
    user_for_token      → the user, or NotSignedInError
    sign_out            → deletes the session
    claim_account, set_password           for the terminal (app/commands/account.py)

A session ends after IDLE_LIMIT without use, and at MAX_AGE whatever happens.
"""

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import User, UserSession
from app.services import passwords
from app.services.errors import (
    ConflictError,
    InvalidCredentialsError,
    InvalidInviteError,
    InvalidRequestError,
    NotFoundError,
    NotSignedInError,
)

IDLE_LIMIT = timedelta(days=7)
MAX_AGE = timedelta(days=30)
# Writing last_used_at on every request would turn every read into a write. Once per
# interval is precise enough for a limit measured in days.
TOUCH_EVERY = timedelta(minutes=10)

EMAIL_TAKEN = "An account with this email already exists. Sign in instead."


def normalize_email(email: str) -> str:
    return email.strip().lower()  # the table requires lowercase (ck_users_email_lowercase)


def check_invite(given: str, required: str | None) -> None:
    """Raise unless `given` is the invite code. Without a required code, anyone may sign up."""
    # compare_digest takes as long for a nearly right guess as for a wrong one.
    if required is not None and not secrets.compare_digest(given.strip().encode(), required.encode()):
        raise InvalidInviteError


def _token_hash(token: str) -> bytes:
    # Fast SHA-256 is right here and wrong for passwords: a token is 256 random bits, so
    # there is nothing to guess.
    return hashlib.sha256(token.encode()).digest()


def _check_password(password: str, email: str) -> None:
    if not passwords.MIN_LENGTH <= len(password) <= passwords.MAX_LENGTH:
        raise InvalidRequestError(f"Use {passwords.MIN_LENGTH} to {passwords.MAX_LENGTH} characters for the password.")
    if password.strip().lower() == email:
        raise InvalidRequestError("Your password can't be your email address.")


def _start_session(db: Session, user_id: uuid.UUID, now: datetime) -> str:
    """Add a session (the caller commits). Always a new token: one that existed before the
    sign-in is never reused, so an attacker can't plant a token and wait (session fixation)."""
    db.execute(
        delete(UserSession).where(
            UserSession.user_id == user_id,
            or_(UserSession.expires_at <= now, UserSession.last_used_at <= now - IDLE_LIMIT),
        )
    )
    token = secrets.token_urlsafe(32)
    db.add(UserSession(user_id=user_id, token_hash=_token_hash(token), last_used_at=now, expires_at=now + MAX_AGE))
    return token


def sign_up(db: Session, *, email: str, display_name: str, password: str, now: datetime | None = None) -> tuple[User, str]:
    email = normalize_email(email)
    _check_password(password, email)
    if db.scalar(select(User.id).where(User.email == email)):
        raise ConflictError(EMAIL_TAKEN)
    user = User(email=email, display_name=display_name, password_hash=passwords.hash_password(password))
    db.add(user)
    try:
        db.flush()
    except IntegrityError as error:  # two sign-ups at once: the unique email decides
        db.rollback()
        raise ConflictError(EMAIL_TAKEN) from error
    token = _start_session(db, user.id, now or datetime.now(UTC))
    db.commit()
    return user, token


def sign_in(db: Session, *, email: str, password: str, now: datetime | None = None) -> tuple[User, str]:
    """The same error, after the same work, whether the email or the password is wrong."""
    user = db.scalar(select(User).where(User.email == normalize_email(email)))
    if not passwords.verify_password(password, user.password_hash if user else None) or user is None:
        raise InvalidCredentialsError
    if user.password_hash and passwords.needs_rehash(user.password_hash):
        user.password_hash = passwords.hash_password(password)
    token = _start_session(db, user.id, now or datetime.now(UTC))
    db.commit()
    return user, token


def user_for_token(db: Session, token: str | None, *, now: datetime | None = None) -> User:
    if not token:
        raise NotSignedInError
    now = now or datetime.now(UTC)
    row = db.execute(
        select(User, UserSession.id, UserSession.last_used_at)
        .join(UserSession, UserSession.user_id == User.id)
        .where(
            UserSession.token_hash == _token_hash(token),
            UserSession.expires_at > now,
            UserSession.last_used_at > now - IDLE_LIMIT,
        )
    ).one_or_none()
    if row is None:
        raise NotSignedInError
    user, session_id, last_used_at = row
    if last_used_at <= now - TOUCH_EVERY:
        db.execute(update(UserSession).where(UserSession.id == session_id).values(last_used_at=now))
        db.commit()
    return user


def sign_out(db: Session, token: str | None) -> None:
    """Delete this session. Without one there is nothing to do: signing out never fails."""
    if token:
        db.execute(delete(UserSession).where(UserSession.token_hash == _token_hash(token)))
        db.commit()


def claim_account(db: Session, *, from_email: str, email: str, display_name: str, password: str) -> User:
    """Turn a user that has no password into a real account. The row and its id stay, so
    everything that user owns stays theirs."""
    user = db.scalar(select(User).where(User.email == normalize_email(from_email)))
    if user is None:
        raise NotFoundError(f"There is no user {from_email}.")
    if user.password_hash:
        raise ConflictError(f"{from_email} already has a password. Use set-password to change it.")
    email = normalize_email(email)
    _check_password(password, email)
    if db.scalar(select(User.id).where(User.email == email, User.id != user.id)):
        raise ConflictError(f"Another account already uses {email}.")
    user.email = email
    user.display_name = display_name
    user.password_hash = passwords.hash_password(password)
    db.commit()
    return user


def set_password(db: Session, *, email: str, password: str) -> User:
    """Replace the password and sign out every browser: whoever knew the old one is out too."""
    email = normalize_email(email)
    user = db.scalar(select(User).where(User.email == email))
    if user is None:
        raise NotFoundError(f"There is no account for {email}.")
    _check_password(password, email)
    user.password_hash = passwords.hash_password(password)
    db.execute(delete(UserSession).where(UserSession.user_id == user.id))
    db.commit()
    return user
