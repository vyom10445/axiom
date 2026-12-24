"""HTTP contract of execution (§4.20): templates and limits, queueing, cancelling, and the
line between executed runs and reported records. Nothing here starts a child process:
the API only queues (the worker's side is tests/execution/)."""

import uuid

import pytest
from fastapi.testclient import TestClient

from app.api.dev_identity import DEV_USER_HEADER
from app.services import experiment_execution

URL = "/api/v1/experiments"


def user() -> dict[str, str]:
    return {DEV_USER_HEADER: f"exec-{uuid.uuid4().hex[:12]}@example.org"}


def experiment(client: TestClient, me: dict) -> dict:
    response = client.post(URL, json={"name": "Optimizers"}, headers=me)
    assert response.status_code == 201
    return response.json()


def queue(client: TestClient, me: dict, experiment_id: str, **body) -> object:
    return client.post(f"{URL}/{experiment_id}/executions", json={"template": "gradient_descent", **body}, headers=me)


@pytest.mark.db
def test_the_templates_limits_and_worker_are_described(db_client: TestClient) -> None:
    body = db_client.get("/api/v1/execution").json()
    ids = [t["id"] for t in body["templates"]]
    assert ids == ["gradient_descent", "logistic_regression", "two_moons_mlp"]
    lr = next(p for p in body["templates"][0]["params"] if p["name"] == "learning_rate")
    assert lr == {"name": "learning_rate", "kind": "float", "default": 0.01, "description": "Step size.", "minimum": 1e-5, "maximum": 1.0, "choices": [], "log": True}
    assert body["limits"] == {"wall_seconds": 60, "cpu_seconds": 60, "memory_mb": 512, "processes": 2, "max_active_per_user": 5}
    assert body["worker"]["command"] == "uv run python -m app.commands.worker"
    assert isinstance(body["worker"]["online"], bool)


@pytest.mark.db
def test_queueing_creates_a_queued_executed_run(db_client: TestClient) -> None:
    me = user()
    exp = experiment(db_client, me)
    response = queue(db_client, me, exp["id"], parameters={"optimizer": "sgd", "steps": 50}, notes="baseline")
    assert response.status_code == 201, response.text
    run = response.json()
    assert (run["status"], run["origin"], run["name"], run["started_at"], run["metrics"]) == ("queued", "executed", "Run 1", None, [])
    assert run["execution"]["template"] == "gradient_descent" and run["execution"]["queued_at"]
    assert {"name": "steps", "value": 50} in run["parameters"] and {"name": "optimizer", "value": "sgd"} in run["parameters"]
    full = db_client.get(f"{URL}/{exp['id']}", headers=me).json()
    assert [m["name"] for m in full["metrics"]] == ["loss", "final_loss", "distance_to_minimum", "diverged"]
    listed = db_client.get(URL, headers=me).json()["items"][0]
    assert listed["runs"]["queued"] == 1
    # A reported run stays a record, with no execution.
    reported = db_client.post(f"{URL}/{exp['id']}/runs", json={}, headers=me).json()
    assert (reported["origin"], reported["execution"]) == ("reported", None)


@pytest.mark.db
@pytest.mark.parametrize(
    ("body", "status", "words"),
    [
        ({"template": "nope"}, 422, "no template"),
        ({"parameters": {"learning_rate": 3}}, 422, "learning_rate must be between"),
        ({"parameters": {"steps": "100"}}, 422, "steps must be a whole number"),
        ({"parameters": {"shell": "rm -rf /"}}, 422, "no parameter 'shell'"),
        ({"parameters": {"seed": 1.5}}, 422, "seed must be a whole number"),
        ({"code": "print(1)"}, 422, "Extra inputs"),
    ],
)
def test_bad_requests_are_refused(db_client: TestClient, body: dict, status: int, words: str) -> None:
    me = user()
    exp = experiment(db_client, me)
    response = queue(db_client, me, exp["id"], **body)
    assert response.status_code == status
    assert words in response.text


@pytest.mark.db
def test_queued_is_not_a_status_users_can_report(db_client: TestClient) -> None:
    me = user()
    exp = experiment(db_client, me)
    assert db_client.post(f"{URL}/{exp['id']}/runs", json={"status": "queued"}, headers=me).status_code == 422
    run = db_client.post(f"{URL}/{exp['id']}/runs", json={}, headers=me).json()
    assert db_client.patch(f"{URL}/{exp['id']}/runs/{run['id']}", json={"status": "queued"}, headers=me).status_code == 422


@pytest.mark.db
def test_an_executed_run_is_not_editable_as_a_record(db_client: TestClient) -> None:
    me = user()
    exp = experiment(db_client, me)
    run = queue(db_client, me, exp["id"]).json()
    path = f"{URL}/{exp['id']}/runs/{run['id']}"
    for change in ({"status": "completed"}, {"parameters": [{"name": "steps", "value": 1}]}):
        response = db_client.patch(path, json=change, headers=me)
        assert response.status_code == 409 and "Axiom executed this run" in response.json()["detail"]
    response = db_client.put(f"{path}/metrics", json={"metrics": [{"name": "loss", "value": 0.1}]}, headers=me)
    assert response.status_code == 409
    assert db_client.patch(path, json={"name": "SGD baseline"}, headers=me).json()["name"] == "SGD baseline"
    # Copying it makes a *reported* run with the same parameters, never an executed one.
    copy = db_client.post(f"{URL}/{exp['id']}/runs", json={"based_on_id": run["id"]}, headers=me).json()
    assert copy["origin"] == "reported" and copy["parameters"] == run["parameters"]


@pytest.mark.db
def test_cancelling(db_client: TestClient) -> None:
    me = user()
    exp = experiment(db_client, me)
    run = queue(db_client, me, exp["id"]).json()
    response = db_client.post(f"{URL}/{exp['id']}/runs/{run['id']}/cancel", headers=me)
    assert response.status_code == 200
    body = response.json()
    assert (body["status"], body["execution"]["failure_code"], body["started_at"]) == ("cancelled", "cancelled", None)
    assert db_client.post(f"{URL}/{exp['id']}/runs/{run['id']}/cancel", headers=me).status_code == 409
    reported = db_client.post(f"{URL}/{exp['id']}/runs", json={}, headers=me).json()
    assert db_client.post(f"{URL}/{exp['id']}/runs/{reported['id']}/cancel", headers=me).status_code == 409


@pytest.mark.db
def test_another_users_experiment_is_not_found(db_client: TestClient) -> None:
    exp = experiment(db_client, user())
    assert queue(db_client, user(), exp["id"]).status_code == 404


@pytest.mark.db
def test_at_most_a_few_active_runs_per_user(db_client: TestClient) -> None:
    me = user()
    exp = experiment(db_client, me)
    for _ in range(experiment_execution.MAX_ACTIVE_PER_USER):
        assert queue(db_client, me, exp["id"]).status_code == 201
    response = queue(db_client, me, exp["id"])
    assert response.status_code == 409 and "already queued or running" in response.json()["detail"]
    assert queue(db_client, user(), experiment(db_client, user())["id"]).status_code in (201, 404)
