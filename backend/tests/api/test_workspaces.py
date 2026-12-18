"""HTTP contract of /api/v1/workspaces: status codes, validation, ownership, headers."""

import uuid

import pytest
from fastapi.testclient import TestClient

from app.api.dev_identity import DEV_USER_EMAIL, DEV_USER_HEADER
from app.core.config import get_settings
from app.main import app

URL = "/api/v1/workspaces"
ALAN = {DEV_USER_HEADER: "alan@example.org"}


def create(client: TestClient, name: str = "Thesis", **extra) -> dict:
    response = client.post(URL, json={"name": name, **extra})
    assert response.status_code == 201, response.text
    return response.json()


# --- create -----------------------------------------------------------------


@pytest.mark.db
def test_create_returns_201_with_location_and_owner(db_client: TestClient) -> None:
    response = db_client.post(URL, json={"name": "  Thesis  ", "description": "Transformers for proteins"})

    assert response.status_code == 201
    body = response.json()
    assert body["name"] == "Thesis"  # surrounding whitespace stripped
    assert body["description"] == "Transformers for proteins"
    assert set(body) == {"id", "owner_id", "name", "description", "created_at", "updated_at"}
    assert response.headers["location"].endswith(f"/api/v1/workspaces/{body['id']}")
    # Owned by the development user, created on first use.
    me = db_client.get(response.headers["location"]).json()
    assert me["owner_id"] == body["owner_id"]


@pytest.mark.db
def test_blank_description_is_stored_as_null(db_client: TestClient) -> None:
    assert create(db_client, description="   ")["description"] is None


@pytest.mark.parametrize(
    "payload",
    [
        {},  # name missing
        {"name": ""},
        {"name": "   "},  # blank after stripping
        {"name": "x" * 201},
        {"name": 42},  # wrong type
        {"name": "Thesis", "description": "x" * 5001},
        {"name": "Thesis", "owner_id": str(uuid.uuid4())},  # the server decides the owner
        {"name": "Thesis", "nmae": "typo"},
    ],
)
@pytest.mark.db
def test_create_rejects_invalid_bodies_with_422(db_client: TestClient, payload: dict) -> None:
    response = db_client.post(URL, json=payload)

    assert response.status_code == 422
    assert isinstance(response.json()["detail"], list)  # field-level errors: {loc, msg, type}


@pytest.mark.db
def test_malformed_json_is_422(db_client: TestClient) -> None:
    response = db_client.post(URL, content=b"{not json", headers={"Content-Type": "application/json"})
    assert response.status_code == 422


@pytest.mark.db
def test_duplicate_name_is_409(db_client: TestClient) -> None:
    create(db_client, "Thesis")

    response = db_client.post(URL, json={"name": "Thesis"})

    assert response.status_code == 409
    assert response.json() == {"detail": "You already have a workspace named 'Thesis'"}


# --- list and read ----------------------------------------------------------


@pytest.mark.db
def test_list_returns_a_page_of_own_workspaces(db_client: TestClient) -> None:
    for name in ["A", "B", "C"]:
        create(db_client, name)
    db_client.post(URL, json={"name": "Alan's"}, headers=ALAN)

    body = db_client.get(URL, params={"limit": 2}).json()

    assert body["total"] == 3
    assert (body["limit"], body["offset"]) == (2, 0)
    assert [w["name"] for w in body["items"]] == ["C", "B"]
    assert db_client.get(URL, params={"offset": 2}).json()["items"][0]["name"] == "A"


@pytest.mark.db
def test_empty_list(db_client: TestClient) -> None:
    assert db_client.get(URL).json() == {"items": [], "total": 0, "limit": 50, "offset": 0}


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 101}, {"offset": -1}, {"limit": "many"}])
@pytest.mark.db
def test_list_rejects_bad_paging(db_client: TestClient, params: dict) -> None:
    assert db_client.get(URL, params=params).status_code == 422


@pytest.mark.db
def test_get_one(db_client: TestClient) -> None:
    workspace = create(db_client)
    assert db_client.get(f"{URL}/{workspace['id']}").json() == workspace


@pytest.mark.db
def test_unknown_id_is_404_and_malformed_id_is_422(db_client: TestClient) -> None:
    assert db_client.get(f"{URL}/{uuid.uuid7()}").json() == {"detail": "Workspace not found"}
    assert db_client.get(f"{URL}/{uuid.uuid7()}").status_code == 404
    assert db_client.get(f"{URL}/not-a-uuid").status_code == 422


# --- update -----------------------------------------------------------------


@pytest.mark.db
def test_patch_changes_only_sent_fields(db_client: TestClient) -> None:
    workspace = create(db_client, "Thesis", description="Draft")
    url = f"{URL}/{workspace['id']}"

    renamed = db_client.patch(url, json={"name": "PhD thesis"})
    assert renamed.status_code == 200
    assert (renamed.json()["name"], renamed.json()["description"]) == ("PhD thesis", "Draft")

    cleared = db_client.patch(url, json={"description": None}).json()
    assert (cleared["name"], cleared["description"]) == ("PhD thesis", None)

    assert db_client.patch(url, json={}).json()["name"] == "PhD thesis"  # empty PATCH: no change


@pytest.mark.parametrize(
    "payload", [{"name": None}, {"name": "  "}, {"owner_id": str(uuid.uuid4())}, {"id": str(uuid.uuid4())}]
)
@pytest.mark.db
def test_patch_rejects_invalid_bodies_with_422(db_client: TestClient, payload: dict) -> None:
    workspace = create(db_client)
    assert db_client.patch(f"{URL}/{workspace['id']}", json=payload).status_code == 422


@pytest.mark.db
def test_patch_to_an_existing_name_is_409(db_client: TestClient) -> None:
    create(db_client, "Thesis")
    survey = create(db_client, "Survey")

    assert db_client.patch(f"{URL}/{survey['id']}", json={"name": "Thesis"}).status_code == 409


# --- delete -----------------------------------------------------------------


@pytest.mark.db
def test_delete_returns_204_then_the_workspace_is_gone(db_client: TestClient) -> None:
    url = f"{URL}/{create(db_client)['id']}"

    response = db_client.delete(url)

    assert response.status_code == 204
    assert response.content == b""
    assert db_client.get(url).status_code == 404
    assert db_client.delete(url).status_code == 404


# --- ownership and the development identity -----------------------------------


@pytest.mark.db
def test_other_users_cannot_see_or_change_a_workspace(db_client: TestClient) -> None:
    workspace = create(db_client)
    url = f"{URL}/{workspace['id']}"

    # 404, not 403: the API doesn't confirm that the id exists.
    assert db_client.get(url, headers=ALAN).status_code == 404
    assert db_client.patch(url, json={"name": "Mine"}, headers=ALAN).status_code == 404
    assert db_client.delete(url, headers=ALAN).status_code == 404
    assert db_client.get(URL, headers=ALAN).json()["total"] == 0
    assert db_client.get(url).json() == workspace  # the owner still has it, unchanged


@pytest.mark.db
def test_default_identity_is_the_local_dev_user(db_client: TestClient) -> None:
    default = create(db_client, "A")
    explicit = db_client.post(URL, json={"name": "B"}, headers={DEV_USER_HEADER: DEV_USER_EMAIL.upper()}).json()

    assert default["owner_id"] == explicit["owner_id"]  # same user; the header email is normalized


@pytest.mark.db
def test_invalid_dev_user_header_is_400(db_client: TestClient) -> None:
    response = db_client.get(URL, headers={DEV_USER_HEADER: "not-an-email"})
    assert response.status_code == 400


def test_production_refuses_user_owned_endpoints(client: TestClient) -> None:
    # No database needed: the identity dependency refuses before any query runs.
    production = get_settings().model_copy(update={"app_env": "production"})
    app.dependency_overrides[get_settings] = lambda: production

    for method, path in [("GET", URL), ("POST", URL), ("GET", f"{URL}/{uuid.uuid7()}")]:
        response = client.request(method, path, json={"name": "x"} if method == "POST" else None)
        assert response.status_code == 501
        assert "not implemented" in response.json()["detail"]


def test_openapi_documents_the_workspace_routes(client: TestClient) -> None:
    paths = client.get("/api/v1/openapi.json").json()["paths"]

    assert set(paths[URL]) == {"get", "post"}
    assert set(paths[f"{URL}/{{workspace_id}}"]) == {"get", "patch", "delete"}
