"""The predefined templates (pure numpy, run in-process here): deterministic, correct where
the maths says what must happen, and strict about their parameters."""

import importlib

import pytest

from app.execution.templates import TEMPLATES, validate_parameters


class Collect:
    def __init__(self) -> None:
        self.curves: dict[str, list[tuple[int, float]]] = {}
        self.finals: dict[str, float] = {}
        self.logs: list[str] = []

    def log(self, message: str) -> None:
        self.logs.append(message)

    def progress(self, fraction: float) -> None:
        assert 0 <= fraction <= 1

    def metric(self, name: str, step: int, value: float) -> None:
        self.curves.setdefault(name, []).append((step, value))

    def final(self, name: str, value: float) -> None:
        self.finals[name] = value


def run(template_id: str, **given) -> Collect:
    template = TEMPLATES[template_id]
    out = Collect()
    importlib.import_module(f"app.execution.templates.{template.module}").run(validate_parameters(template, given), out)
    declared = {m.name for m in template.metrics}
    assert set(out.curves) | set(out.finals) <= declared  # only what the template declares
    return out


@pytest.mark.parametrize("template_id", list(TEMPLATES))
def test_the_same_seed_gives_the_same_results(template_id: str) -> None:
    noisy = {"gradient_noise": 0.5} if template_id == "gradient_descent" else {}
    assert run(template_id, seed=7, **noisy).__dict__ == run(template_id, seed=7, **noisy).__dict__
    if template_id != "gradient_descent":
        assert run(template_id, seed=7).finals != run(template_id, seed=8).finals


def test_gradient_descent_converges_on_the_quadratic_and_reports_divergence() -> None:
    good = run("gradient_descent", function="quadratic", optimizer="sgd", learning_rate=0.1, steps=500)
    assert good.finals["distance_to_minimum"] < 1e-6 and good.finals["diverged"] == 0
    # SGD on (x² + 10y²)/2 is stable only for learning rates below 2/10: 0.25 must blow up.
    bad = run("gradient_descent", function="quadratic", optimizer="sgd", learning_rate=0.25, steps=2000)
    assert bad.finals == {"diverged": 1}
    assert any("Diverged" in line for line in bad.logs)
    assert len(bad.curves["loss"]) < 2001  # stopped early, the curve kept up to there


def test_logistic_regression_tracks_how_separable_the_classes_are() -> None:
    apart = run("logistic_regression", class_separation=6.0, samples=1000)
    together = run("logistic_regression", class_separation=0.0, samples=1000)
    assert apart.finals["test_accuracy"] > 0.97
    assert 0.35 < together.finals["test_accuracy"] < 0.65  # no signal: about chance
    losses = [v for _, v in apart.curves["train_loss"]]
    assert losses[-1] < losses[0]


def test_the_network_learns_the_moons_and_a_line_cannot() -> None:
    net = run("two_moons_mlp", seed=1)
    assert net.finals["test_accuracy"] > 0.9
    assert net.curves["test_accuracy"][-1][0] == 1000  # the last epoch is recorded
    tiny = run("two_moons_mlp", seed=1, epochs=1)
    assert tiny.finals["test_accuracy"] < net.finals["test_accuracy"]


@pytest.mark.parametrize(
    ("given", "message"),
    [
        ({"learning_rate": 2.0}, "learning_rate must be between"),
        ({"steps": 10.5}, "steps must be a whole number"),
        ({"steps": True}, "steps must be a whole number"),
        ({"optimizer": "lbfgs"}, "optimizer must be one of"),
        ({"code": "import os"}, "has no parameter 'code'"),
        ({"seed": -1}, "seed must be between"),
        ({"start_x": float("nan")}, "start_x must be a number"),
    ],
)
def test_parameters_are_checked_against_the_template(given: dict, message: str) -> None:
    with pytest.raises(ValueError, match=message):
        validate_parameters(TEMPLATES["gradient_descent"], given)


def test_defaults_fill_in_and_order_follows_the_template() -> None:
    values = validate_parameters(TEMPLATES["gradient_descent"], {"seed": 3, "steps": 20})
    assert list(values) == [p.name for p in TEMPLATES["gradient_descent"].params]
    assert values["steps"] == 20 and values["seed"] == 3 and values["optimizer"] == "adam"
    assert isinstance(values["learning_rate"], float)
