"""DEVELOPMENT-ONLY IDENTITY. This is NOT authentication.

Axiom has no authentication yet (an open decision, docs/ARCHITECTURE.md §8). But
workspaces belong to users, so the API needs *some* answer to "who is acting?".
This module gives a deliberately weak answer that works only locally:

    * By default, every request acts as one local user, dev@axiom.local
      (created on first use).
    * A request may send `X-Dev-User: someone@example.org` to act as another local
      user. Tests use this to prove that users can't see each other's workspaces.
      Anyone can send any value: that's why this must never run in production.
    * With APP_ENV=production every request that needs a user is refused with
      501 Not Implemented, so a deployment can't accidentally expose everyone's
      data to everyone.

When authentication is built, `get_current_user` gets replaced by one that reads a
verified credential, and this file is deleted. Routes don't change: they only see
the `CurrentUser` alias from app/api/deps.py.
"""

from typing import Annotated

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models import User
from app.services import users as user_service

DEV_USER_EMAIL = "dev@axiom.local"
DEV_USER_HEADER = "X-Dev-User"


def get_current_user(
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    x_dev_user: Annotated[str | None, Header(max_length=320, description="Development only: act as this local user.")] = None,
) -> User:
    if settings.app_env == "production":
        raise HTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail="Authentication is not implemented; user-owned endpoints are development-only.",
        )

    email = (x_dev_user or DEV_USER_EMAIL).strip().lower()
    local, _, domain = email.partition("@")
    if not local or not domain:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=f"{DEV_USER_HEADER} must be an email address"
        )
    return user_service.ensure_user(db, email, display_name=local)
