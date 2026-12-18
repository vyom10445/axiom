"""Schema tests: the tables, constraints and relationships behave as designed.

The constraint tests are the important ones. They prove that PostgreSQL itself
rejects bad data, so a bug in a future service can't corrupt the database.
Each failing write is wrapped in `begin_nested()` (a SAVEPOINT), so the error
rolls back only that write and the test can continue.
"""

import uuid

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.base import Base
from app.models import Paper, User, Workspace, workspace_papers


def make_user(session: Session, email: str = "ada@example.org") -> User:
    user = User(email=email, display_name="Ada")
    session.add(user)
    session.flush()
    return user


def count(session: Session, table) -> int:
    return session.scalar(select(func.count()).select_from(table))


def test_metadata_registers_the_domain_tables() -> None:
    assert {"users", "workspaces", "papers", "workspace_papers"} <= set(Base.metadata.tables)


@pytest.mark.db
def test_database_schema_matches_the_models(db_session: Session) -> None:
    # The same comparison `alembic revision --autogenerate` runs. An empty diff means
    # every model change has a migration and it has been applied.
    context = MigrationContext.configure(db_session.connection())
    assert compare_metadata(context, Base.metadata) == []


@pytest.mark.db
def test_defaults_ids_and_timestamps(db_session: Session) -> None:
    user = make_user(db_session)
    paper = Paper(owner=user, title="Attention Is All You Need")
    db_session.add(paper)
    db_session.flush()
    db_session.refresh(paper)  # load the values the database generated

    assert user.id.version == 7
    assert paper.created_at.tzinfo is not None
    assert paper.authors == []  # server default '{}', not NULL


@pytest.mark.db
def test_one_to_many_ownership_and_many_to_many_links(db_session: Session) -> None:
    user = make_user(db_session)
    thesis = Workspace(owner=user, name="Thesis")
    survey = Workspace(owner=user, name="Survey")
    paper = Paper(owner=user, title="Deep Residual Learning", authors=["K. He", "X. Zhang"])
    thesis.papers.append(paper)
    survey.papers.append(paper)  # one paper, two workspaces, stored once
    db_session.add_all([thesis, survey])
    db_session.flush()
    db_session.expire_all()  # force the next reads to come from the database

    assert {w.name for w in user.workspaces} == {"Thesis", "Survey"}
    assert user.papers == [paper]
    assert {w.name for w in paper.workspaces} == {"Thesis", "Survey"}
    assert count(db_session, Paper) == 1
    assert count(db_session, workspace_papers) == 2


@pytest.mark.db
def test_a_paper_cannot_be_linked_to_the_same_workspace_twice(db_session: Session) -> None:
    user = make_user(db_session)
    workspace = Workspace(owner=user, name="Thesis")
    paper = Paper(owner=user, title="A")
    db_session.add_all([workspace, paper])
    db_session.flush()
    db_session.execute(workspace_papers.insert().values(workspace_id=workspace.id, paper_id=paper.id))

    with pytest.raises(IntegrityError, match="pk_workspace_papers"), db_session.begin_nested():
        db_session.execute(workspace_papers.insert().values(workspace_id=workspace.id, paper_id=paper.id))


@pytest.mark.db
def test_duplicate_doi_is_rejected_per_user_only(db_session: Session) -> None:
    ada, alan = make_user(db_session), make_user(db_session, "alan@example.org")
    db_session.add(Paper(owner=ada, title="A", doi="10.1000/xyz"))
    db_session.flush()

    with pytest.raises(IntegrityError, match="uq_papers_owner_id_doi"), db_session.begin_nested():
        db_session.add(Paper(owner=ada, title="A again", doi="10.1000/xyz"))
        db_session.flush()

    # Another user's Library may hold the same paper, and NULL DOIs never collide.
    db_session.add_all([Paper(owner=alan, title="A", doi="10.1000/xyz"), Paper(owner=ada, title="B"), Paper(owner=ada, title="C")])
    db_session.flush()
    assert count(db_session, Paper) == 4


@pytest.mark.db
def test_workspace_names_are_unique_per_owner(db_session: Session) -> None:
    ada, alan = make_user(db_session), make_user(db_session, "alan@example.org")
    db_session.add_all([Workspace(owner=ada, name="Thesis"), Workspace(owner=alan, name="Thesis")])
    db_session.flush()

    with pytest.raises(IntegrityError, match="uq_workspaces_owner_id_name"), db_session.begin_nested():
        db_session.add(Workspace(owner=ada, name="Thesis"))
        db_session.flush()


@pytest.mark.parametrize(
    ("make_row", "constraint"),
    [
        (lambda: User(email="Ada@Example.org", display_name="Ada"), "ck_users_email_lowercase"),
        (lambda: User(email="ada@example.org", display_name="   "), "ck_users_display_name_not_blank"),
        (lambda: Workspace(owner=User(email="a@b.c", display_name="A"), name=" "), "ck_workspaces_name_not_blank"),
        (lambda: Paper(owner=User(email="a@b.c", display_name="A"), title=""), "ck_papers_title_not_blank"),
        (
            lambda: Paper(owner=User(email="a@b.c", display_name="A"), title="T", publication_year=99),
            "ck_papers_publication_year_range",
        ),
    ],
)
@pytest.mark.db
def test_check_constraints_reject_invalid_rows(db_session: Session, make_row, constraint: str) -> None:
    with pytest.raises(IntegrityError, match=constraint), db_session.begin_nested():
        db_session.add(make_row())
        db_session.flush()


@pytest.mark.db
def test_foreign_key_rejects_an_unknown_owner(db_session: Session) -> None:
    with pytest.raises(IntegrityError, match="fk_workspaces_owner_id_users"), db_session.begin_nested():
        db_session.add(Workspace(owner_id=uuid.uuid7(), name="Orphan"))
        db_session.flush()


@pytest.mark.db
def test_deleting_a_workspace_removes_links_but_keeps_papers(db_session: Session) -> None:
    user = make_user(db_session)
    workspace = Workspace(owner=user, name="Thesis", papers=[Paper(owner=user, title="A")])
    db_session.add(workspace)
    db_session.flush()

    db_session.delete(workspace)
    db_session.flush()

    assert count(db_session, workspace_papers) == 0
    assert count(db_session, Paper) == 1


@pytest.mark.db
def test_deleting_a_paper_removes_it_from_every_workspace(db_session: Session) -> None:
    user = make_user(db_session)
    paper = Paper(owner=user, title="A")
    db_session.add_all([Workspace(owner=user, name="X", papers=[paper]), Workspace(owner=user, name="Y", papers=[paper])])
    db_session.flush()

    db_session.delete(paper)
    db_session.flush()

    assert count(db_session, workspace_papers) == 0
    assert count(db_session, Workspace) == 2


@pytest.mark.db
def test_deleting_a_user_cascades_to_everything_they_own(db_session: Session) -> None:
    user = make_user(db_session)
    db_session.add(Workspace(owner=user, name="Thesis", papers=[Paper(owner=user, title="A")]))
    db_session.flush()
    db_session.expire_all()  # children not loaded: the database's ON DELETE CASCADE does the work

    db_session.delete(user)
    db_session.flush()

    assert (count(db_session, Workspace), count(db_session, Paper), count(db_session, workspace_papers)) == (0, 0, 0)
