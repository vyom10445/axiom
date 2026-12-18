"""Shared FastAPI dependencies, as reusable type aliases.

Writing `db: DbSession` in a route is the same as
`db: Annotated[Session, Depends(get_db)]`, just shorter and consistent everywhere.
`CurrentUser` is the acting user. Today it comes from the development-only
identity (app/api/dev_identity.py); when authentication exists, only the function
behind this alias changes, and no route has to.
"""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import Session

from app.api.dev_identity import get_current_user
from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models import User

DbSession = Annotated[Session, Depends(get_db)]
SettingsDep = Annotated[Settings, Depends(get_settings)]
CurrentUser = Annotated[User, Depends(get_current_user)]
