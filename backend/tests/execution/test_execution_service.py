"""The execution lifecycle against Postgres: queue, claim, execute in the sandbox, record.

Each test's run is queued with an old `queued_at`, so `claim_next` takes it before any real
queued run in the development database; everything is rolled back afterwards.
"""

import sys
import uuid
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.execution.sandbox import Limits
from app.models import Experiment, ExperimentMetric, ExperimentRun, User
from app.services import experiment_execution as execution
from app.services import experiments
from app.services.errors import ConflictError, InvalidRequestError

pytestmark = [pytest.mark.db, pytest.mark.skipif(sys.platform != "win32", reason="the limits are Windows Job Objects")]

LONG_AGO = datetime(2001, 1, 1, tzinfo=UTC)
MISBEHAVE = Path(__file__).parent / "children" / "misbehave.py"


@pytest.fixture
def owner(db_session: Session) -> uuid.UUID:
    user = User(email=f"exec-{uuid.uuid4().hex[:12]}@example.org", display_name="Execution test")
    db_session.add(user)
    db_session.flush()
    return user.id


@pytest.fixture
def experiment(db_session: Session, owner: uuid.UUID) -> Experiment:
    return experiments.create_experiment(db_session, owner, {"name": "Optimizers", "metrics": [{"name": "loss", "goal": "lower"}]})


@pytest.fixture
def scope(db_session: Session):
    @contextmanager
    def session_scope():
        yield db_session

    return session_scope


def misbehave(monkeypatch: pytest.MonkeyPatch, kind: str) -> None:
    """Send the misbehaving test child (`runner=MISBEHAVE`) a job whose `template` picks its behaviour."""
    real = execution.run_job
    monkeypatch.setattr(execution, "run_job", lambda job, **kwargs: real({"template": kind, "parameters": {}}, **kwargs))


def queue(db: Session, owner, experiment, template="gradient_descent", **parameters) -> ExperimentRun:
    return execution.queue_run(db, owner, experiment.id, template_id=template, parameters=parameters, now=LONG_AGO)


def test_a_queued_template_runs_and_its_results_are_recorded(db_session, owner, experiment, scope) -> None:
    run = queue(db_session, owner, experiment, function="quadratic", optimizer="sgd", learning_rate=0.1, steps=200)
    assert (run.status, run.origin, run.template, run.template_version) == ("queued", "executed", "gradient_descent", 1)
    assert run.started_at is None and run.queued_at == LONG_AGO
    assert [p["name"] for p in run.parameters][:3] == ["function", "optimizer", "learning_rate"]  # template order, defaults in

    claimed = execution.claim_next(db_session)
    assert claimed.run_id == run.id
    db_session.refresh(run)
    assert run.status == "running" and run.started_at is not None

    assert execution.execute(scope, claimed) == "completed"
    db_session.expire_all()
    run = experiments.get_run(db_session, owner, experiment.id, run.id)
    assert run.status == "completed" and run.completed_at >= run.started_at and run.progress == 1.0
    assert run.failure_code is None
    records = {r["name"]: r for r in experiments.metric_records(run)}
    assert len(records["loss"]["points"]) == 201 and records["loss"]["points"][0]["step"] == 0
    assert records["distance_to_minimum"]["value"] < 1e-6
    assert run.environment["numpy"] and run.environment["template_version"] == 1
    assert run.environment["limits"]["memory_mb"] == execution.LIMITS.memory_mb
    assert "Completed" in run.logs and "limits:" in run.logs
    # The template's metrics joined the design, after the experiment's own (kept as given).
    names = [m["name"] for m in db_session.get(Experiment, experiment.id).metrics]
    assert names == ["loss", "final_loss", "distance_to_minimum", "diverged"]


def test_the_same_parameters_give_the_same_values(db_session, owner, experiment, scope) -> None:
    values = []
    for _ in range(2):
        run = queue(db_session, owner, experiment, template="logistic_regression", epochs=30, seed=4)
        execution.execute(scope, execution.claim_next(db_session))
        db_session.expire_all()
        values.append({(m.name, m.step): m.value for m in db_session.scalars(select(ExperimentMetric).where(ExperimentMetric.run_id == run.id))})
    assert values[0] == values[1] and len(values[0]) == 64


def test_a_diverging_template_still_completed(db_session, owner, experiment, scope) -> None:
    queue(db_session, owner, experiment, function="quadratic", optimizer="sgd", learning_rate=0.5, steps=3000)
    claimed = execution.claim_next(db_session)
    assert execution.execute(scope, claimed) == "completed"
    run = db_session.get(ExperimentRun, claimed.run_id)
    db_session.refresh(run)
    assert {m.name: m.value for m in run.metrics if m.step is None} == {"diverged": 1.0}
    assert "Diverged at step" in run.logs


@pytest.mark.parametrize(
    ("kind", "limits", "code"),
    [
        ("sleep", Limits(wall_seconds=2), "timeout"),
        ("memory", Limits(memory_mb=200, wall_seconds=30), "memory_limit"),
        ("crash", Limits(), "crashed"),
        ("inspect", Limits(), "bad_output"),  # writes an event the protocol doesn't know
    ],
)
def test_failures_are_recorded_with_their_reason_and_no_results(
    db_session, owner, experiment, scope, monkeypatch, kind, limits, code
) -> None:
    run = queue(db_session, owner, experiment)
    claimed = execution.claim_next(db_session)
    misbehave(monkeypatch, kind)
    status = execution.execute(scope, claimed, limits=limits, runner=MISBEHAVE)
    db_session.expire_all()
    run = experiments.get_run(db_session, owner, experiment.id, run.id)
    assert (status, run.status, run.failure_code) == ("failed", "failed", code)
    assert run.metrics == []
    assert run.failure_detail and run.completed_at is not None
    if code == "crashed":
        assert "ValueError: a template bug" in run.failure_detail and "about to fail" in run.logs


def test_a_queued_run_is_cancelled_at_once_and_never_runs(db_session, owner, experiment) -> None:
    run = queue(db_session, owner, experiment)
    run = execution.cancel_run(db_session, owner, experiment.id, run.id)
    assert (run.status, run.failure_code, run.started_at) == ("cancelled", "cancelled", None)
    assert execution.claim_next(db_session) is None or execution.claim_next(db_session).run_id != run.id
    with pytest.raises(ConflictError, match="already finished"):
        execution.cancel_run(db_session, owner, experiment.id, run.id)


def test_a_running_run_is_stopped_when_cancelled(db_session, owner, experiment, scope, monkeypatch) -> None:
    run = queue(db_session, owner, experiment)
    claimed = execution.claim_next(db_session)
    execution.cancel_run(db_session, owner, experiment.id, run.id)  # asked before the child even starts
    misbehave(monkeypatch, "sleep")
    status = execution.execute(scope, claimed, runner=MISBEHAVE, limits=Limits(wall_seconds=30))
    db_session.expire_all()
    run = db_session.get(ExperimentRun, run.id)
    assert (status, run.status, run.failure_code) == ("cancelled", "cancelled", "cancelled")


def test_a_run_whose_worker_vanished_is_failed_not_retried(db_session, owner, experiment) -> None:
    run = queue(db_session, owner, experiment)
    execution.claim_next(db_session)
    db_session.execute(update(ExperimentRun).where(ExperimentRun.id == run.id).values(heartbeat_at=datetime.now(UTC) - timedelta(minutes=5)))
    assert execution.recover_stale(db_session) >= 1
    db_session.expire_all()
    run = db_session.get(ExperimentRun, run.id)
    assert (run.status, run.failure_code) == ("failed", "worker_lost")


def test_parameters_and_the_queue_are_bounded(db_session, owner, experiment) -> None:
    with pytest.raises(InvalidRequestError, match="learning_rate must be between"):
        queue(db_session, owner, experiment, learning_rate=50.0)
    with pytest.raises(InvalidRequestError, match="no template"):
        queue(db_session, owner, experiment, template="os.system")
    for _ in range(execution.MAX_ACTIVE_PER_USER):
        queue(db_session, owner, experiment)
    with pytest.raises(ConflictError, match="already queued or running"):
        queue(db_session, owner, experiment)


def test_an_executed_run_cant_be_edited_as_a_record(db_session, owner, experiment) -> None:
    run = queue(db_session, owner, experiment)
    for changes in ({"status": "completed"}, {"parameters": []}, {"started_at": datetime.now(UTC)}):
        with pytest.raises(ConflictError, match="Axiom executed this run"):
            experiments.update_run(db_session, owner, experiment.id, run.id, changes)
    with pytest.raises(ConflictError, match="Axiom executed this run"):
        experiments.replace_metrics(db_session, owner, experiment.id, run.id, [{"name": "loss", "value": 0.1}])
    renamed = experiments.update_run(db_session, owner, experiment.id, run.id, {"name": "Adam baseline", "notes": "first try"})
    assert (renamed.name, renamed.notes, renamed.status) == ("Adam baseline", "first try", "queued")
