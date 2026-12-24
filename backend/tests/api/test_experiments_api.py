"""HTTP contract of /api/v1/experiments: records of experiments, runs and their results.

Each test acts as its own user (a random X-Dev-User), so real data in the development
database can't change what it sees.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dev_identity import DEV_USER_HEADER

URL = "/api/v1/experiments"


def user() -> dict[str, str]:
    return {DEV_USER_HEADER: f"exp-{uuid.uuid4().hex[:12]}@example.org"}


def new_experiment(client: TestClient, me: dict, **fields) -> dict:
    response = client.post(URL, json={"name": "Warmup ablation", **fields}, headers=me)
    assert response.status_code == 201, response.text
    return response.json()


def new_run(client: TestClient, me: dict, experiment_id: str, **fields) -> dict:
    response = client.post(f"{URL}/{experiment_id}/runs", json=fields, headers=me)
    assert response.status_code == 201, response.text
    return response.json()


def iso(moment: datetime) -> str:
    return moment.isoformat()


# --- experiments ---------------------------------------------------------------


@pytest.mark.db
def test_an_experiment_records_its_design_and_links(db_client: TestClient) -> None:
    me = user()
    workspace = db_client.post("/api/v1/workspaces", json={"name": "Thesis"}, headers=me).json()
    response = db_client.post(
        URL,
        json={
            "name": "  Warmup ablation  ",
            "hypothesis": "Linear warmup stabilises early training",
            "method": "Transformer encoder",
            "dataset": "IWSLT14 de-en",
            "dataset_details": "   ",
            "metrics": [{"name": "BLEU", "goal": "higher"}, {"name": "loss", "goal": "lower"}, {"name": "tokens/s"}],
            "workspace_id": workspace["id"],
        },
        headers=me,
    )

    assert response.status_code == 201, response.text
    body = response.json()
    assert response.headers["location"].endswith(f"{URL}/{body['id']}")
    assert body["name"] == "Warmup ablation"
    assert body["dataset_details"] is None  # blank means not given
    assert [m["name"] for m in body["metrics"]] == ["BLEU", "loss", "tokens/s"]  # order kept
    assert body["metrics"][2]["goal"] is None
    assert body["workspace"] == {"id": workspace["id"], "name": "Thesis"}
    assert body["paper"] is None
    assert body["runs"] == []


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"name": "  "},
        {"name": "x", "metrics": [{"name": "BLEU"}, {"name": "BLEU"}]},
        {"name": "x", "metrics": [{"name": "BLEU", "goal": "up"}]},
        {"name": "x", "owner_id": str(uuid.uuid4())},
    ],
)
@pytest.mark.db
def test_invalid_experiments_are_422(db_client: TestClient, payload: dict) -> None:
    assert db_client.post(URL, json=payload, headers=user()).status_code == 422


@pytest.mark.db
def test_links_must_be_the_users_own(db_client: TestClient) -> None:
    other = db_client.post("/api/v1/workspaces", json={"name": "Theirs"}, headers=user()).json()
    me = user()
    response = db_client.post(URL, json={"name": "x", "workspace_id": other["id"]}, headers=me)
    assert response.status_code == 404
    assert db_client.post(URL, json={"name": "x", "paper_id": str(uuid.uuid4())}, headers=me).status_code == 404


@pytest.mark.db
def test_update_list_and_delete(db_client: TestClient) -> None:
    me = user()
    first = new_experiment(db_client, me, name="First")
    second = new_experiment(db_client, me, name="Second", method="ResNet-18")

    patched = db_client.patch(f"{URL}/{first['id']}", json={"method": "ViT-S", "description": None}, headers=me)
    assert patched.status_code == 200
    assert patched.json()["method"] == "ViT-S"
    assert db_client.patch(f"{URL}/{first['id']}", json={"name": None}, headers=me).status_code == 422

    # A run on the second makes it the most recent activity.
    new_run(db_client, me, second["id"])
    items = db_client.get(URL, headers=me).json()["items"]
    assert [i["name"] for i in items] == ["Second", "First"]
    assert items[0]["runs"] == {"planned": 1, "queued": 0, "running": 0, "completed": 0, "failed": 0, "cancelled": 0}

    assert db_client.delete(f"{URL}/{second['id']}", headers=me).status_code == 204
    assert db_client.get(f"{URL}/{second['id']}", headers=me).status_code == 404
    assert [i["name"] for i in db_client.get(URL, headers=me).json()["items"]] == ["First"]


@pytest.mark.db
def test_another_users_experiment_is_404(db_client: TestClient) -> None:
    mine = new_experiment(db_client, user())
    stranger = user()
    assert db_client.get(f"{URL}/{mine['id']}", headers=stranger).status_code == 404
    assert db_client.patch(f"{URL}/{mine['id']}", json={"name": "x"}, headers=stranger).status_code == 404
    assert db_client.delete(f"{URL}/{mine['id']}", headers=stranger).status_code == 404
    assert db_client.post(f"{URL}/{mine['id']}/runs", json={}, headers=stranger).status_code == 404
    assert db_client.get(URL, headers=stranger).json()["items"] == []


@pytest.mark.db
def test_deleting_the_workspace_unlinks_the_experiment(db_client: TestClient) -> None:
    me = user()
    workspace = db_client.post("/api/v1/workspaces", json={"name": "Thesis"}, headers=me).json()
    experiment = new_experiment(db_client, me, workspace_id=workspace["id"])
    assert db_client.get(URL, params={"workspace_id": workspace["id"]}, headers=me).json()["items"][0]["id"] == experiment["id"]

    assert db_client.delete(f"/api/v1/workspaces/{workspace['id']}", headers=me).status_code == 204
    kept = db_client.get(f"{URL}/{experiment['id']}", headers=me)
    assert kept.status_code == 200
    assert kept.json()["workspace"] is None


# --- runs ----------------------------------------------------------------------


@pytest.mark.db
def test_a_run_starts_planned_with_its_configuration(db_client: TestClient) -> None:
    me = user()
    experiment = new_experiment(db_client, me)
    run = new_run(
        db_client,
        me,
        experiment["id"],
        parameters=[
            {"name": "lr", "value": 0.0005},
            {"name": "warmup_steps", "value": 4000},
            {"name": "optimizer", "value": "adam"},
            {"name": "label_smoothing", "value": True},
        ],
    )

    assert run["name"] == "Run 1"
    assert run["status"] == "planned"
    assert run["started_at"] is None and run["completed_at"] is None
    assert run["metrics"] == []
    # Order and JSON types kept: 4000 stays an integer, true stays a boolean.
    assert run["parameters"] == [
        {"name": "lr", "value": 0.0005},
        {"name": "warmup_steps", "value": 4000},
        {"name": "optimizer", "value": "adam"},
        {"name": "label_smoothing", "value": True},
    ]
    assert new_run(db_client, me, experiment["id"])["name"] == "Run 2"


@pytest.mark.parametrize(
    "parameters",
    [
        [{"name": "lr", "value": 1}, {"name": "lr", "value": 2}],  # twice
        [{"name": "lr", "value": {"nested": 1}}],  # objects aren't parameter values
        [{"name": "lr", "value": None}],
        [{"name": "seed", "value": 2**60}],  # would lose precision in the browser
        [{"name": " ", "value": 1}],
    ],
)
@pytest.mark.db
def test_invalid_parameters_are_422(db_client: TestClient, parameters: list) -> None:
    me = user()
    experiment = new_experiment(db_client, me)
    response = db_client.post(f"{URL}/{experiment['id']}/runs", json={"parameters": parameters}, headers=me)
    assert response.status_code == 422


@pytest.mark.db
def test_reported_status_sets_the_times(db_client: TestClient) -> None:
    me = user()
    experiment = new_experiment(db_client, me)
    run = new_run(db_client, me, experiment["id"])
    runs = f"{URL}/{experiment['id']}/runs/{run['id']}"

    running = db_client.patch(runs, json={"status": "running"}, headers=me).json()
    assert running["status"] == "running"
    assert running["started_at"] is not None and running["completed_at"] is None

    done = db_client.patch(runs, json={"status": "completed"}, headers=me).json()
    assert done["started_at"] == running["started_at"]
    assert done["completed_at"] >= done["started_at"]


@pytest.mark.db
def test_a_past_run_can_be_recorded_with_its_times(db_client: TestClient) -> None:
    me = user()
    experiment = new_experiment(db_client, me)
    start = datetime.now(UTC) - timedelta(days=2)
    run = new_run(
        db_client, me, experiment["id"], status="failed", started_at=iso(start), completed_at=iso(start + timedelta(hours=3))
    )
    assert run["status"] == "failed"
    assert datetime.fromisoformat(run["completed_at"]) - datetime.fromisoformat(run["started_at"]) == timedelta(hours=3)


@pytest.mark.parametrize(
    ("fields", "status_code"),
    [
        ({"status": "planned", "started_at": "2026-01-01T00:00:00Z"}, 422),  # a planned run hasn't started
        ({"status": "running", "completed_at": "2026-01-01T00:00:00Z"}, 422),  # running isn't finished
        ({"status": "completed", "started_at": "2026-01-02T00:00:00Z", "completed_at": "2026-01-01T00:00:00Z"}, 422),
        ({"status": "running", "started_at": "2999-01-01T00:00:00Z"}, 422),  # the future
        ({"status": "running", "started_at": "2026-01-01T00:00:00"}, 422),  # no timezone
        ({"status": "succeeded"}, 422),
    ],
)
@pytest.mark.db
def test_contradictory_times_are_refused(db_client: TestClient, fields: dict, status_code: int) -> None:
    me = user()
    experiment = new_experiment(db_client, me)
    assert db_client.post(f"{URL}/{experiment['id']}/runs", json=fields, headers=me).status_code == status_code


@pytest.mark.db
def test_a_finished_run_is_kept_as_recorded(db_client: TestClient) -> None:
    me = user()
    experiment = new_experiment(db_client, me)
    run = new_run(db_client, me, experiment["id"], parameters=[{"name": "lr", "value": 0.001}], status="completed")
    runs = f"{URL}/{experiment['id']}/runs/{run['id']}"

    for change in ({"parameters": [{"name": "lr", "value": 0.01}]}, {"status": "running"}, {"completed_at": iso(datetime.now(UTC))}):
        response = db_client.patch(runs, json=change, headers=me)
        assert response.status_code == 409, change
        assert "Copy it into a new run" in response.json()["detail"]

    # Sending the recorded values back isn't a change; the name and notes stay editable.
    same = db_client.patch(
        runs, json={"parameters": run["parameters"], "status": "completed", "name": "Baseline", "notes": "seed 1"}, headers=me
    )
    assert same.status_code == 200, same.text
    assert (same.json()["name"], same.json()["notes"]) == ("Baseline", "seed 1")


@pytest.mark.db
def test_copying_a_run_keeps_its_lineage(db_client: TestClient) -> None:
    me = user()
    experiment = new_experiment(db_client, me)
    base = new_run(db_client, me, experiment["id"], parameters=[{"name": "lr", "value": 0.001}], status="completed")

    copy = new_run(db_client, me, experiment["id"], based_on_id=base["id"])
    assert copy["based_on_id"] == base["id"]
    assert copy["parameters"] == base["parameters"]
    assert copy["status"] == "planned"

    changed = new_run(db_client, me, experiment["id"], based_on_id=base["id"], parameters=[{"name": "lr", "value": 0.01}])
    assert changed["parameters"] == [{"name": "lr", "value": 0.01}]

    # Deleting the original keeps the copies and their parameters.
    assert db_client.delete(f"{URL}/{experiment['id']}/runs/{base['id']}", headers=me).status_code == 204
    runs = db_client.get(f"{URL}/{experiment['id']}", headers=me).json()["runs"]
    assert [(r["name"], r["based_on_id"]) for r in runs] == [("Run 2", None), ("Run 3", None)]
    assert runs[0]["parameters"] == [{"name": "lr", "value": 0.001}]


@pytest.mark.db
def test_a_run_can_only_copy_a_run_of_the_same_experiment(db_client: TestClient) -> None:
    me = user()
    one, two = new_experiment(db_client, me, name="One"), new_experiment(db_client, me, name="Two")
    foreign = new_run(db_client, me, one["id"])
    response = db_client.post(f"{URL}/{two['id']}/runs", json={"based_on_id": foreign["id"]}, headers=me)
    assert response.status_code == 404


@pytest.mark.db
def test_run_names_are_unique_within_an_experiment(db_client: TestClient) -> None:
    me = user()
    experiment = new_experiment(db_client, me)
    new_run(db_client, me, experiment["id"], name="Baseline")
    response = db_client.post(f"{URL}/{experiment['id']}/runs", json={"name": "Baseline"}, headers=me)
    assert response.status_code == 409
    # Another experiment may reuse it.
    other = new_experiment(db_client, me, name="Other")
    assert new_run(db_client, me, other["id"], name="Baseline")["name"] == "Baseline"


# --- results ---------------------------------------------------------------------


@pytest.mark.db
def test_a_planned_run_has_no_results(db_client: TestClient) -> None:
    me = user()
    experiment = new_experiment(db_client, me)
    run = new_run(db_client, me, experiment["id"])
    response = db_client.put(
        f"{URL}/{experiment['id']}/runs/{run['id']}/metrics", json={"metrics": [{"name": "BLEU", "value": 27.3}]}, headers=me
    )
    assert response.status_code == 409
    assert "planned run has no results" in response.json()["detail"]


@pytest.mark.db
def test_results_are_final_values_and_curves_replaced_as_a_whole(db_client: TestClient) -> None:
    me = user()
    experiment = new_experiment(db_client, me)
    run = new_run(db_client, me, experiment["id"], status="running")
    metrics = f"{URL}/{experiment['id']}/runs/{run['id']}/metrics"

    first = db_client.put(
        metrics,
        json={
            "metrics": [
                {"name": "loss", "points": [{"step": 200, "value": 2.1}, {"step": 100, "value": 3.4}]},
                {"name": "BLEU", "value": 27},
            ]
        },
        headers=me,
    )
    assert first.status_code == 200, first.text
    assert first.json()["metrics"] == [
        {"name": "BLEU", "value": 27.0, "points": []},
        {"name": "loss", "value": None, "points": [{"step": 100, "value": 3.4}, {"step": 200, "value": 2.1}]},
    ]

    # Recording again replaces everything: the same step can be recorded again, BLEU is gone.
    second = db_client.put(
        metrics, json={"metrics": [{"name": "loss", "value": 1.9, "points": [{"step": 100, "value": 3.3}]}]}, headers=me
    )
    assert second.status_code == 200, second.text
    assert second.json()["metrics"] == [{"name": "loss", "value": 1.9, "points": [{"step": 100, "value": 3.3}]}]

    # A finished run's results stay correctable.
    db_client.patch(f"{URL}/{experiment['id']}/runs/{run['id']}", json={"status": "completed"}, headers=me)
    assert db_client.put(metrics, json={"metrics": []}, headers=me).json()["metrics"] == []


@pytest.mark.parametrize(
    "metrics",
    [
        [{"name": "loss"}],  # no value and no points
        [{"name": "loss", "value": 1}, {"name": "loss", "value": 2}],
        [{"name": "loss", "points": [{"step": 1, "value": 1}, {"step": 1, "value": 2}]}],
        [{"name": "loss", "points": [{"step": -1, "value": 1}]}],
        [{"name": "loss", "value": "high"}],
    ],
)
@pytest.mark.db
def test_invalid_results_are_422(db_client: TestClient, metrics: list) -> None:
    me = user()
    experiment = new_experiment(db_client, me)
    run = new_run(db_client, me, experiment["id"], status="running")
    response = db_client.put(f"{URL}/{experiment['id']}/runs/{run['id']}/metrics", json={"metrics": metrics}, headers=me)
    assert response.status_code == 422


@pytest.mark.db
def test_nan_is_refused(db_client: TestClient) -> None:
    me = user()
    experiment = new_experiment(db_client, me)
    run = new_run(db_client, me, experiment["id"], status="running")
    response = db_client.put(
        f"{URL}/{experiment['id']}/runs/{run['id']}/metrics",
        content='{"metrics": [{"name": "loss", "value": NaN}]}',
        headers={**me, "Content-Type": "application/json"},
    )
    assert response.status_code == 422


@pytest.mark.db
def test_deleting_an_experiment_deletes_its_runs_and_results(db_client: TestClient, db_session: Session) -> None:
    me = user()
    experiment = new_experiment(db_client, me)
    run = new_run(db_client, me, experiment["id"], status="running")
    db_client.put(f"{URL}/{experiment['id']}/runs/{run['id']}/metrics", json={"metrics": [{"name": "loss", "value": 1}]}, headers=me)

    assert db_client.delete(f"{URL}/{experiment['id']}", headers=me).status_code == 204
    left = db_session.execute(
        text("SELECT (SELECT count(*) FROM experiment_runs WHERE id = :r), (SELECT count(*) FROM experiment_metrics WHERE run_id = :r)"),
        {"r": run["id"]},
    ).one()
    assert tuple(left) == (0, 0)


# --- the database's own rules (the API checks them first; these are the backstop) ---


@pytest.mark.db
def test_one_final_value_per_metric_even_with_null_steps(db_client: TestClient, db_session: Session) -> None:
    me = user()
    experiment = new_experiment(db_client, me)
    run = new_run(db_client, me, experiment["id"], status="running")
    insert = text("INSERT INTO experiment_metrics (id, run_id, name, step, value) VALUES (gen_random_uuid(), :r, 'acc', NULL, 1)")
    db_session.execute(insert, {"r": run["id"]})
    with pytest.raises(IntegrityError, match="uq_experiment_metrics_run_id_name_step"):
        with db_session.begin_nested():
            db_session.execute(insert, {"r": run["id"]})


@pytest.mark.parametrize(
    ("assignment", "constraint"),
    [
        ("status = 'completed'", "completed_when_finished"),  # finished without a completion time
        ("started_at = now()", "not_started_yet"),
        ("status = 'done'", "status_valid"),
    ],
)
@pytest.mark.db
def test_run_state_checks(db_client: TestClient, db_session: Session, assignment: str, constraint: str) -> None:
    me = user()
    experiment = new_experiment(db_client, me)
    run = new_run(db_client, me, experiment["id"])
    with pytest.raises(IntegrityError, match=constraint):
        with db_session.begin_nested():
            db_session.execute(text(f"UPDATE experiment_runs SET {assignment} WHERE id = :r"), {"r": run["id"]})
