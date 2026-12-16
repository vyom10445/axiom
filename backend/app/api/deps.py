"""Shared FastAPI dependencies, as reusable type aliases.

Writing `db: DbSession` in a route is the same as
`db: Annotated[Session, Depends(get_db)]`, just shorter and consistent everywhere.
Future cross-cutting dependencies (e.g. the current user) belong here too.
"""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.session import get_db

DbSession = Annotated[Session, Depends(get_db)]
SettingsDep = Annotated[Settings, Depends(get_settings)]
