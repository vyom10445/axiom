"""Who the API tests act as. Test code only: the app has no such header.

Most API tests aren't about signing in, so `db_client` replaces the session check with this:
the user named in `X-Test-User` (created on first use), or one default user. The real check
is tested in tests/api/test_auth_api.py.
"""

from typing import Annotated

from fastapi import Depends, Header
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models import User
from app.services import users as user_service

TEST_USER_HEADER = "X-Test-User"


def current_test_user(
    db: Annotated[Session, Depends(get_db)], x_test_user: Annotated[str, Header()] = "tester@example.org"
) -> User:
    return user_service.ensure_user(db, x_test_user, display_name=x_test_user.partition("@")[0])
