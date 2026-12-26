"""Authentication at the HTTP boundary: accounts, the session cookie, and what is closed
without one. These use the real session check (`auth_client`), not the tests' stand-in user."""

import re
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.main import app
from app.models import User, UserSession
from app.services import auth as auth_service
from app.services import users as user_service

AUTH = "/api/v1/auth"
PASSWORD = "correct horse battery"
ADA = {"email": "ada@example.org", "display_name": "Ada Lovelace", "password": PASSWORD}
COOKIE = "axiom_session"

OPEN = {
    ("GET", f"{AUTH}/signup"),
    ("GET", "/api/v1/health"),
    ("GET", "/api/v1/health/db"),
    ("POST", f"{AUTH}/signup"),
    ("POST", f"{AUTH}/signin"),
    ("POST", f"{AUTH}/signout"),
}


def sign_up(client: TestClient, **changes) -> dict:
    response = client.post(f"{AUTH}/signup", json={**ADA, **changes})
    assert response.status_code == 201, response.text
    return response.json()


def sign_in(client: TestClient, email: str = ADA["email"], password: str = PASSWORD):
    return client.post(f"{AUTH}/signin", json={"email": email, "password": password})


# --- What is closed -----------------------------------------------------------


def test_every_endpoint_needs_a_signed_in_user_unless_listed(client: TestClient) -> None:
    # From the API's own description, so an endpoint added later is checked without
    # anyone remembering to. No database: the check refuses before any query runs.
    checked = 0
    for path, operations in app.openapi()["paths"].items():
        for method in (m.upper() for m in operations):
            if (method, path) in OPEN:
                continue
            response = client.request(method, re.sub(r"\{[^}]+\}", str(uuid.uuid7()), path))
            assert response.status_code == 401, (method, path, response.text)
            assert response.json() == {"detail": "Sign in to continue.", "code": "not_signed_in"}
            checked += 1
    assert checked > 50


def test_the_old_development_header_does_nothing(client: TestClient) -> None:
    assert client.get("/api/v1/papers", headers={"X-Dev-User": "dev@axiom.local"}).status_code == 401
    assert client.get("/api/v1/papers", headers={"X-Test-User": "ada@example.org"}).status_code == 401


@pytest.mark.db
def test_an_invented_cookie_is_refused(auth_client: TestClient) -> None:
    for value in ("x", "a" * 43, str(uuid.uuid4())):
        auth_client.cookies.set(COOKIE, value)
        assert auth_client.get(f"{AUTH}/me").status_code == 401
        auth_client.cookies.clear()


# --- Accounts -----------------------------------------------------------------


@pytest.mark.db
def test_sign_up_signs_in_and_stores_only_hashes(auth_client: TestClient, db_session: Session) -> None:
    response = auth_client.post(f"{AUTH}/signup", json={**ADA, "email": "  Ada@Example.ORG "})
    assert response.status_code == 201
    assert not {"password_hash", "token", "token_hash"} & set(response.json())
    assert auth_client.cookies[COOKIE] not in response.text
    assert response.json()["email"] == "ada@example.org"
    assert auth_client.get(f"{AUTH}/me").json() == response.json()

    user = db_session.scalars(select(User).where(User.email == "ada@example.org")).one()
    assert user.password_hash.startswith("$argon2id$") and PASSWORD not in user.password_hash
    token = auth_client.cookies[COOKIE]
    session = db_session.scalars(select(UserSession).where(UserSession.user_id == user.id)).one()
    assert len(token) >= 43 and token.encode() not in session.token_hash and len(session.token_hash) == 32


@pytest.mark.db
def test_the_cookie_is_httponly_and_samesite(auth_client: TestClient) -> None:
    header = auth_client.post(f"{AUTH}/signup", json=ADA).headers["set-cookie"]
    assert header.startswith(f"{COOKIE}=")
    assert "HttpOnly" in header and "samesite=lax" in header.lower() and "Path=/" in header
    assert "Max-Age=2592000" in header and "Domain" not in header and "Secure" not in header


@pytest.mark.db
def test_the_production_cookie_is_secure_and_host_only(auth_client: TestClient) -> None:
    production = get_settings().model_copy(update={"app_env": "production"})
    app.dependency_overrides[get_settings] = lambda: production
    header = auth_client.post(f"{AUTH}/signup", json=ADA).headers["set-cookie"]
    assert header.startswith("__Host-axiom_session=")
    assert "Secure" in header and "HttpOnly" in header and "Path=/" in header and "Domain" not in header


@pytest.mark.db
def test_an_email_has_one_account(auth_client: TestClient) -> None:
    sign_up(auth_client)
    response = auth_client.post(f"{AUTH}/signup", json={**ADA, "email": "ADA@example.org"})
    assert response.status_code == 409 and "already exists" in response.json()["detail"]


@pytest.mark.parametrize(
    "changes",
    [
        {"email": "ada"}, {"email": "ada@localhost"}, {"email": "a b@example.org"}, {"email": "İ@example.org"},
        {"display_name": "   "}, {"display_name": "A\x00da"}, {"password": "short-pass1"}, {"password": "x" * 129},
        {"is_admin": True},
    ],
)  # fmt: skip
def test_bad_sign_ups_are_refused_without_echoing_the_password(client: TestClient, changes: dict) -> None:
    body = {**ADA, **changes}
    response = client.post(f"{AUTH}/signup", json=body)
    assert response.status_code == 422
    assert body["password"] not in response.text and '"input"' not in response.text


def test_a_missing_field_does_not_echo_the_password(client: TestClient) -> None:
    # Pydantic reports the whole body as the "input" of a missing field.
    response = client.post(f"{AUTH}/signup", json={"password": PASSWORD})
    assert response.status_code == 422 and PASSWORD not in response.text


@pytest.mark.db
def test_the_password_cannot_be_the_email(auth_client: TestClient) -> None:
    response = auth_client.post(f"{AUTH}/signup", json={**ADA, "password": "Ada@example.org"})
    assert response.status_code == 422 and "email address" in response.json()["detail"]


# --- Signing in and out -------------------------------------------------------


@pytest.mark.db
def test_sign_out_ends_the_session_on_the_server(auth_client: TestClient) -> None:
    sign_up(auth_client)
    token = auth_client.cookies[COOKIE]
    response = auth_client.post(f"{AUTH}/signout")
    assert response.status_code == 204 and COOKIE not in auth_client.cookies

    auth_client.cookies.set(COOKIE, token)  # a copy of the old cookie is worthless
    assert auth_client.get(f"{AUTH}/me").status_code == 401
    auth_client.cookies.clear()
    assert auth_client.post(f"{AUTH}/signout").status_code == 204  # nothing to do, not an error


@pytest.mark.db
def test_signing_in_replaces_the_browsers_session(auth_client: TestClient, db_session: Session) -> None:
    user = sign_up(auth_client)
    first = auth_client.cookies[COOKIE]
    assert sign_in(auth_client, "ADA@example.org").json() == user
    assert auth_client.cookies[COOKIE] != first
    assert len(db_session.scalars(select(UserSession).where(UserSession.user_id == uuid.UUID(user["id"]))).all()) == 1


@pytest.mark.db
def test_wrong_email_and_wrong_password_look_the_same(auth_client: TestClient, db_session: Session) -> None:
    sign_up(auth_client)
    auth_client.cookies.clear()
    user_service.ensure_user(db_session, "nopassword@example.org", "No password")
    answers = [
        sign_in(auth_client, password="not the password"),
        sign_in(auth_client, "nobody@example.org"),
        sign_in(auth_client, "nopassword@example.org"),  # the local user before it is claimed
        sign_in(auth_client, "not an email"),
    ]
    assert {a.status_code for a in answers} == {401}
    assert {a.text for a in answers} == {'{"detail":"That email and password don\'t match an account.","code":"invalid_credentials"}'}
    assert COOKIE not in auth_client.cookies


@pytest.mark.db
def test_guessing_is_stopped_even_with_the_right_password(auth_client: TestClient) -> None:
    sign_up(auth_client)
    auth_client.cookies.clear()
    for _ in range(10):
        assert sign_in(auth_client, password="wrong").status_code == 401
    response = sign_in(auth_client)
    assert response.status_code == 429 and response.json()["code"] == "too_many_attempts"
    assert 0 < int(response.headers["retry-after"]) <= 900
    assert sign_in(auth_client, "someone@example.org").status_code == 401  # other accounts aren't blocked


# --- Expiry -------------------------------------------------------------------


@pytest.mark.db
@pytest.mark.parametrize(
    "values",
    [
        {"last_used_at": datetime.now(UTC) - auth_service.IDLE_LIMIT - timedelta(minutes=1)},
        {"expires_at": datetime.now(UTC) - timedelta(minutes=1)},
    ],
    ids=["idle", "too old"],
)
def test_an_expired_session_is_refused(auth_client: TestClient, db_session: Session, values: dict) -> None:
    sign_up(auth_client)
    db_session.execute(update(UserSession).values(**values))
    assert auth_client.get("/api/v1/papers").status_code == 401


@pytest.mark.db
def test_use_extends_the_idle_limit(auth_client: TestClient, db_session: Session) -> None:
    sign_up(auth_client)
    earlier = datetime.now(UTC) - timedelta(days=6)
    db_session.execute(update(UserSession).values(last_used_at=earlier))
    assert auth_client.get(f"{AUTH}/me").status_code == 200
    db_session.expire_all()
    assert db_session.scalars(select(UserSession.last_used_at)).one() > earlier + timedelta(days=5)


# --- CSRF ---------------------------------------------------------------------


@pytest.mark.db
@pytest.mark.parametrize("origin", ["https://evil.example", "http://localhost:5173.evil.example", "null", ""])
def test_writes_from_other_sites_are_refused_even_with_the_cookie(auth_client: TestClient, origin: str) -> None:
    sign_up(auth_client)
    response = auth_client.post("/api/v1/workspaces", json={"name": "Planted"}, headers={"Origin": origin})
    assert response.status_code == 403 and response.json()["code"] == "untrusted_origin"
    assert "access-control-allow-origin" not in response.headers
    assert auth_client.get("/api/v1/workspaces").json()["total"] == 0


def test_writes_without_an_origin_are_refused(client: TestClient) -> None:
    del client.headers["Origin"]
    assert client.post(f"{AUTH}/signin", json={"email": "a", "password": "b"}).status_code == 403
    assert client.get("/api/v1/health").status_code == 200  # reads don't need one


# --- Authorization: one user's records are invisible to another ---------------


@pytest.mark.db
def test_two_signed_in_users_cannot_reach_each_others_records(auth_client: TestClient, db_session: Session) -> None:
    ada = sign_up(auth_client)
    made = {
        "workspaces": auth_client.post("/api/v1/workspaces", json={"name": "Private"}).json(),
        "experiments": auth_client.post("/api/v1/experiments", json={"name": "Private"}).json(),
    }
    assert made["workspaces"]["owner_id"] == ada["id"]
    adas_cookie = auth_client.cookies[COOKIE]

    auth_client.cookies.clear()
    sign_up(auth_client, email="grace@example.org", display_name="Grace")
    for kind, record in made.items():
        url = f"/api/v1/{kind}/{record['id']}"
        assert auth_client.get(url).status_code == 404
        assert auth_client.patch(url, json={"name": "Mine"}).status_code == 404
        assert auth_client.delete(url).status_code == 404
        assert auth_client.get(f"/api/v1/{kind}").json()["items"] == []

    auth_client.cookies.clear()
    auth_client.cookies.set(COOKIE, adas_cookie)  # still there, unchanged, for Ada
    assert auth_client.get(f"/api/v1/workspaces/{made['workspaces']['id']}").json()["name"] == "Private"


# --- invite code ---------------------------------------------------------------------

CODE = "blue-heron-lamp-42"


@pytest.fixture
def invited_only(auth_client: TestClient) -> TestClient:
    settings = get_settings().model_copy(update={"signup_invite_code": SecretStr(CODE)})
    app.dependency_overrides[get_settings] = lambda: settings
    return auth_client


@pytest.mark.db
def test_without_an_invite_code_anyone_can_sign_up(auth_client: TestClient) -> None:
    assert auth_client.get(f"{AUTH}/signup").json() == {"invite_required": False}
    sign_up(auth_client)


@pytest.mark.db
def test_signing_up_needs_the_invite_code(invited_only: TestClient) -> None:
    assert invited_only.get(f"{AUTH}/signup").json() == {"invite_required": True}
    for wrong in ({}, {"invite_code": "blue-heron-lamp-43"}, {"invite_code": "\u00e9"}):
        response = invited_only.post(f"{AUTH}/signup", json={**ADA, **wrong})
        assert (response.status_code, response.json()["code"]) == (403, "invalid_invite")
        assert CODE not in response.text and "set-cookie" not in response.headers
    sign_up(invited_only, invite_code=f" {CODE} ")
    assert invited_only.get(f"{AUTH}/me").status_code == 200


@pytest.mark.db
def test_only_with_the_code_is_a_taken_email_admitted(invited_only: TestClient) -> None:
    sign_up(invited_only, invite_code=CODE)
    assert invited_only.post(f"{AUTH}/signup", json=ADA).status_code == 403
    assert invited_only.post(f"{AUTH}/signup", json={**ADA, "invite_code": CODE}).status_code == 409


@pytest.mark.db
def test_guessing_the_invite_code_is_limited_and_being_invited_is_not(invited_only: TestClient) -> None:
    for i in range(12):
        sign_up(invited_only, email=f"invited{i}@example.org", invite_code=CODE)
    answers = [invited_only.post(f"{AUTH}/signup", json={**ADA, "invite_code": f"guess {i}"}).status_code for i in range(11)]
    assert answers == [403] * 10 + [429]


# --- caching ---------------------------------------------------------------------------


@pytest.mark.db
def test_no_response_may_be_kept_by_a_shared_cache(auth_client: TestClient) -> None:
    sign_up(auth_client)
    responses = [
        auth_client.get("/api/v1/papers"),
        auth_client.get("/api/v1/nowhere"),
        auth_client.post(f"{AUTH}/signin", json={}, headers={"Origin": "https://evil.example"}),
    ]
    assert [r.status_code for r in responses] == [200, 404, 403]
    assert {r.headers["cache-control"] for r in responses} == {"private, no-store"}
