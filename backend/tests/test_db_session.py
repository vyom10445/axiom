import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db.base import Base
from app.db.session import engine, get_db


def test_base_metadata_has_naming_convention() -> None:
    assert Base.metadata.naming_convention["pk"] == "pk_%(table_name)s"


@pytest.mark.db
def test_get_db_yields_a_working_session_and_closes_it() -> None:
    dependency = get_db()
    session = next(dependency)
    assert isinstance(session, Session)
    assert session.execute(text("SELECT 1")).scalar_one() == 1

    checked_out_before_close = engine.pool.checkedout()
    with pytest.raises(StopIteration):
        next(dependency)  # runs the `finally: session.close()` block
    assert engine.pool.checkedout() == checked_out_before_close - 1  # connection returned to pool
