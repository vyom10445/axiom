"""Workspace and user services, called directly: no HTTP involved."""

import uuid

import pytest
from sqlalchemy.orm import Session

from app.models import Workspace
from app.services import users as user_service
from app.services import workspaces as service
from app.services.errors import ConflictError, NotFoundError

pytestmark = pytest.mark.db


@pytest.fixture
def ada(db_session: Session):
    return user_service.ensure_user(db_session, "ada@example.org", "Ada")


@pytest.fixture
def alan(db_session: Session):
    return user_service.ensure_user(db_session, "alan@example.org", "Alan")


def test_ensure_user_is_idempotent_and_normalizes_email(db_session: Session) -> None:
    first = user_service.ensure_user(db_session, "  Grace@Example.ORG ", "Grace")
    second = user_service.ensure_user(db_session, "grace@example.org", "Someone else")

    assert first.id == second.id
    assert second.email == "grace@example.org"
    assert second.display_name == "Grace"  # an existing user is returned unchanged


def test_create_then_get(db_session: Session, ada) -> None:
    created = service.create_workspace(db_session, ada.id, name="Thesis", description=None)

    fetched = service.get_workspace(db_session, ada.id, created.id)
    assert fetched.id == created.id
    assert fetched.owner_id == ada.id
    assert fetched.created_at is not None


def test_another_users_workspace_is_not_found(db_session: Session, ada, alan) -> None:
    workspace = service.create_workspace(db_session, ada.id, name="Thesis", description=None)

    with pytest.raises(NotFoundError):
        service.get_workspace(db_session, alan.id, workspace.id)
    with pytest.raises(NotFoundError):
        service.update_workspace(db_session, alan.id, workspace.id, {"name": "Mine now"})
    with pytest.raises(NotFoundError):
        service.delete_workspace(db_session, alan.id, workspace.id)
    assert service.get_workspace(db_session, ada.id, workspace.id).name == "Thesis"  # untouched


def test_duplicate_name_is_a_conflict_per_owner(db_session: Session, ada, alan) -> None:
    service.create_workspace(db_session, ada.id, name="Thesis", description=None)

    with pytest.raises(ConflictError):
        service.create_workspace(db_session, ada.id, name="Thesis", description=None)
    # The session is still usable after the conflict, and another user may use the name.
    service.create_workspace(db_session, alan.id, name="Thesis", description=None)


def test_partial_update_changes_only_given_fields(db_session: Session, ada) -> None:
    workspace = service.create_workspace(db_session, ada.id, name="Thesis", description="Draft")

    renamed = service.update_workspace(db_session, ada.id, workspace.id, {"name": "PhD thesis"})
    assert (renamed.name, renamed.description) == ("PhD thesis", "Draft")

    cleared = service.update_workspace(db_session, ada.id, workspace.id, {"description": None})
    assert (cleared.name, cleared.description) == ("PhD thesis", None)

    unchanged = service.update_workspace(db_session, ada.id, workspace.id, {})
    assert unchanged.name == "PhD thesis"


def test_rename_to_an_existing_name_is_a_conflict(db_session: Session, ada) -> None:
    service.create_workspace(db_session, ada.id, name="Thesis", description=None)
    survey = service.create_workspace(db_session, ada.id, name="Survey", description=None)

    with pytest.raises(ConflictError):
        service.update_workspace(db_session, ada.id, survey.id, {"name": "Thesis"})
    assert service.get_workspace(db_session, ada.id, survey.id).name == "Survey"  # rolled back


def test_update_refuses_fields_that_are_not_updatable(db_session: Session, ada, alan) -> None:
    workspace = service.create_workspace(db_session, ada.id, name="Thesis", description=None)

    with pytest.raises(ValueError, match="owner_id"):
        service.update_workspace(db_session, ada.id, workspace.id, {"owner_id": alan.id})


def test_delete(db_session: Session, ada) -> None:
    workspace = service.create_workspace(db_session, ada.id, name="Thesis", description=None)

    service.delete_workspace(db_session, ada.id, workspace.id)

    assert db_session.get(Workspace, workspace.id) is None
    with pytest.raises(NotFoundError):
        service.delete_workspace(db_session, ada.id, workspace.id)


def test_list_is_scoped_paged_and_newest_first(db_session: Session, ada, alan) -> None:
    names = [f"W{i}" for i in range(5)]
    for name in names:
        service.create_workspace(db_session, ada.id, name=name, description=None)
    service.create_workspace(db_session, alan.id, name="Not Ada's", description=None)

    first_page, total = service.list_workspaces(db_session, ada.id, limit=2, offset=0)
    rest, _ = service.list_workspaces(db_session, ada.id, limit=10, offset=2)

    assert total == 5
    # All rows were created in one test transaction, so now() (the transaction's start
    # time) gave them equal updated_at; the id tie-breaker (UUIDv7, time-ordered) decides.
    assert [w.name for w in first_page + list(rest)] == list(reversed(names))


def test_unknown_id_is_not_found(db_session: Session, ada) -> None:
    with pytest.raises(NotFoundError):
        service.get_workspace(db_session, ada.id, uuid.uuid7())
