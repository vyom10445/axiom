"""PATCH /auth/me: the profile, and onboarding that can be resumed, skipped and finished once."""

import pytest
from fastapi.testclient import TestClient

ME = "/api/v1/auth/me"
ACCOUNT = {"email": "ada@example.org", "display_name": "Ada", "password": "correct horse battery"}


@pytest.fixture
def ada(auth_client: TestClient) -> TestClient:
    assert auth_client.post("/api/v1/auth/signup", json=ACCOUNT).status_code == 201
    return auth_client


@pytest.mark.db
def test_a_new_account_starts_at_the_first_step_with_nothing_assumed(ada: TestClient) -> None:
    me = ada.get(ME).json()
    assert (me["onboarding_step"], me["onboarding_completed_at"]) == ("name", None)
    assert (me["research_interests"], me["experience"]) == ([], None)


@pytest.mark.db
def test_progress_is_kept_for_another_browser(ada: TestClient) -> None:
    saved = ada.patch(ME, json={"display_name": " Ada L. ", "research_interests": ["Optimizers"], "onboarding_step": "workspace"})
    assert saved.status_code == 200
    ada.cookies.clear()
    ada.post("/api/v1/auth/signin", json={"email": ACCOUNT["email"], "password": ACCOUNT["password"]})
    me = ada.get(ME).json()
    assert me == saved.json()
    assert (me["display_name"], me["research_interests"], me["onboarding_step"]) == ("Ada L.", ["Optimizers"], "workspace")


@pytest.mark.db
def test_skipping_needs_no_answers_and_the_first_finish_is_kept(ada: TestClient) -> None:
    done = ada.patch(ME, json={"onboarding_completed": True}).json()["onboarding_completed_at"]
    assert done is not None
    again = ada.patch(ME, json={"onboarding_completed": True, "onboarding_step": "name"}).json()
    assert again["onboarding_completed_at"] == done


@pytest.mark.db
def test_onboarding_is_never_required_by_the_api(ada: TestClient) -> None:
    assert ada.post("/api/v1/workspaces", json={"name": "Straight to work"}).status_code == 201


@pytest.mark.db
def test_omitted_fields_stay_and_experience_can_be_cleared(ada: TestClient) -> None:
    ada.patch(ME, json={"research_interests": ["GNNs", "gnns", " Vision "], "experience": "new"})
    me = ada.patch(ME, json={"experience": None}).json()
    assert (me["research_interests"], me["experience"], me["display_name"]) == (["GNNs", "Vision"], None, "Ada")


@pytest.mark.db
@pytest.mark.parametrize(
    "body",
    [
        {"display_name": "  "}, {"display_name": None}, {"research_interests": None}, {"research_interests": [" "]},
        {"research_interests": ["x" * 81]}, {"research_interests": [str(n) for n in range(11)]}, {"research_interests": ["a\x00b"]},
        {"experience": "expert"}, {"onboarding_step": "done"}, {"onboarding_completed": False}, {"email": "new@example.org"},
        {"onboarding_completed_at": None}, {"password_hash": "x"},
    ],
)  # fmt: skip
def test_invalid_changes_are_refused_and_change_nothing(ada: TestClient, body: dict) -> None:
    before = ada.get(ME).json()
    assert ada.patch(ME, json=body).status_code == 422
    assert ada.get(ME).json() == before


@pytest.mark.db
def test_a_profile_belongs_to_its_user(ada: TestClient) -> None:
    ada.patch(ME, json={"research_interests": ["Private"]})
    ada.cookies.clear()
    grace = ada.post("/api/v1/auth/signup", json={**ACCOUNT, "email": "grace@example.org"}).json()
    assert grace["research_interests"] == [] and grace["onboarding_completed_at"] is None
