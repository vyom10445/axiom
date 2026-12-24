"""The predefined experiment templates and their specifications.

A template is Axiom's own code (numpy only), reviewed and tested. A user chooses only its
parameters, each with a declared kind and bounds, so no user text is ever executed. The
bounds also bound the work: no allowed combination should come near the sandbox's limits.

This module imports nothing from `app`: the API validates parameters with it, and the
child process (runner.py, started in isolated mode) imports it to find the template.

Bump a template's `version` when its code changes what it computes. Each executed run
records the version that produced it, so results stay comparable only within one version.
"""

import math
from dataclasses import dataclass, field
from typing import Literal

SEED_MAX = 2**31 - 1


@dataclass(frozen=True)
class Param:
    name: str
    kind: Literal["float", "int", "choice"]
    default: float | int | str
    description: str
    minimum: float | None = None
    maximum: float | None = None
    choices: tuple[str, ...] = ()
    log: bool = False  # spans orders of magnitude (a learning rate): a log slider fits it


@dataclass(frozen=True)
class MetricSpec:
    name: str
    goal: Literal["higher", "lower"] | None
    description: str
    curve: bool = False  # recorded by step (otherwise one final value)


@dataclass(frozen=True)
class Template:
    id: str
    version: int
    title: str
    summary: str
    module: str  # the module in this package that runs it
    params: tuple[Param, ...]
    metrics: tuple[MetricSpec, ...]
    notes: tuple[str, ...] = field(default=())


SEED = Param("seed", "int", 0, "Random seed: the same seed and parameters give the same results.", 0, SEED_MAX)

TEMPLATES: dict[str, Template] = {
    t.id: t
    for t in (
        Template(
            id="gradient_descent",
            version=1,
            title="Gradient descent on a test function",
            summary="An optimizer minimizing a two-variable function from a starting point, step by step.",
            module="gradient_descent",
            params=(
                Param("function", "choice", "rosenbrock", "The function to minimize.", choices=("quadratic", "rosenbrock")),
                Param("optimizer", "choice", "adam", "The update rule.", choices=("sgd", "momentum", "adam")),
                Param("learning_rate", "float", 0.01, "Step size.", 1e-5, 1.0, log=True),
                Param("momentum", "float", 0.9, "Momentum's decay (momentum optimizer only).", 0.0, 0.99),
                Param("steps", "int", 1000, "Number of updates.", 10, 5000),
                Param("start_x", "float", -1.5, "Starting x.", -5.0, 5.0),
                Param("start_y", "float", 2.0, "Starting y.", -5.0, 5.0),
                Param("gradient_noise", "float", 0.0, "Gaussian noise added to each gradient (stochastic gradients).", 0.0, 5.0),
                SEED,
            ),
            metrics=(
                MetricSpec("loss", "lower", "The function's value at each step.", curve=True),
                MetricSpec("final_loss", "lower", "The function's value after the last step."),
                MetricSpec("distance_to_minimum", "lower", "Distance from the last point to the known minimum."),
                MetricSpec("diverged", "lower", "1 if the iterates blew up (stopped early), 0 otherwise."),
            ),
            notes=(
                "Quadratic: f(x, y) = (x² + 10y²) / 2, minimum at (0, 0). Rosenbrock: f(x, y) = (1 − x)² + 100(y − x²)², minimum at (1, 1).",
                "Adam uses β₁ = 0.9, β₂ = 0.999, ε = 1e-8.",
            ),
        ),
        Template(
            id="logistic_regression",
            version=1,
            title="Logistic regression on two generated classes",
            summary="A linear classifier trained by full-batch gradient descent on two Gaussian clusters.",
            module="logistic_regression",
            params=(
                Param("samples", "int", 400, "Generated points, both classes together.", 20, 5000),
                Param("class_separation", "float", 2.0, "Distance between the two clusters' centres (each has unit variance).", 0.0, 6.0),
                Param("test_fraction", "float", 0.25, "Share of points held out for testing.", 0.1, 0.5),
                Param("learning_rate", "float", 0.5, "Step size.", 1e-4, 10.0, log=True),
                Param("l2", "float", 0.0, "L2 penalty on the weights.", 0.0, 1.0),
                Param("epochs", "int", 200, "Passes over the training set.", 1, 2000),
                SEED,
            ),
            metrics=(
                MetricSpec("train_loss", "lower", "Cross-entropy on the training set, per epoch.", curve=True),
                MetricSpec("test_accuracy", "higher", "Share of held-out points classified correctly (also per epoch).", curve=True),
                MetricSpec("train_accuracy", "higher", "Share of training points classified correctly."),
                MetricSpec("test_loss", "lower", "Cross-entropy on the held-out points."),
                MetricSpec("diverged", "lower", "1 if the loss became NaN or infinite (stopped early), 0 otherwise."),
            ),
            notes=("Features are standardized with the training set's mean and deviation.",),
        ),
        Template(
            id="two_moons_mlp",
            version=1,
            title="A small neural network on two moons",
            summary="A one-hidden-layer network trained by full-batch gradient descent on two interleaved half circles.",
            module="mlp",
            params=(
                Param("samples", "int", 400, "Generated points, both classes together.", 50, 2000),
                Param("noise", "float", 0.2, "Gaussian noise added to the points.", 0.0, 0.5),
                Param("hidden_units", "int", 16, "Width of the hidden layer.", 2, 64),
                Param("activation", "choice", "tanh", "The hidden layer's activation.", choices=("tanh", "relu", "sigmoid")),
                Param("learning_rate", "float", 0.5, "Step size.", 1e-4, 5.0, log=True),
                Param("epochs", "int", 1000, "Passes over the training set.", 1, 3000),
                Param("test_fraction", "float", 0.25, "Share of points held out for testing.", 0.1, 0.5),
                SEED,
            ),
            metrics=(
                MetricSpec("train_loss", "lower", "Cross-entropy on the training set, per epoch.", curve=True),
                MetricSpec("test_accuracy", "higher", "Share of held-out points classified correctly (every 10 epochs, and at the end).", curve=True),
                MetricSpec("train_accuracy", "higher", "Share of training points classified correctly."),
                MetricSpec("test_loss", "lower", "Cross-entropy on the held-out points."),
                MetricSpec("diverged", "lower", "1 if the loss became NaN or infinite (stopped early), 0 otherwise."),
            ),
            notes=("Weights start from Glorot-uniform initialization; the output is one sigmoid unit.",),
        ),
    )
}


def validate_parameters(template: Template, given: dict[str, object]) -> dict[str, float | int | str]:
    """The template's parameters from what the user gave: defaults filled in, in the
    template's order. Raises ValueError with a message for the user on anything else."""
    unknown = sorted(set(given) - {p.name for p in template.params})
    if unknown:
        raise ValueError(f"{template.title} has no parameter {unknown[0]!r}")
    values: dict[str, float | int | str] = {}
    for param in template.params:
        value = given.get(param.name, param.default)
        if param.kind == "choice":
            if value not in param.choices:
                raise ValueError(f"{param.name} must be one of {', '.join(param.choices)}")
        elif param.kind == "int":
            if isinstance(value, bool) or not isinstance(value, int):
                raise ValueError(f"{param.name} must be a whole number")
        else:
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
                raise ValueError(f"{param.name} must be a number")
            value = float(value)
        if param.kind != "choice" and not (param.minimum <= value <= param.maximum):  # type: ignore[operator]
            raise ValueError(f"{param.name} must be between {param.minimum:g} and {param.maximum:g}")
        values[param.name] = value
    return values
