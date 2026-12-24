"""Logistic regression on two generated Gaussian classes (template "logistic_regression", v1)."""

import numpy as np

from ._data import accuracy, cross_entropy, sigmoid, split


def run(params: dict, out) -> None:
    rng = np.random.default_rng(params["seed"])
    n, epochs, lr, l2 = params["samples"], params["epochs"], params["learning_rate"], params["l2"]
    # Two unit-variance clusters, their centres `class_separation` apart along a random direction.
    direction = rng.standard_normal(2)
    direction /= np.linalg.norm(direction)
    y = (np.arange(n) % 2).astype(float)
    centres = np.outer(y - 0.5, direction) * params["class_separation"]
    x = centres + rng.standard_normal((n, 2))
    x_train, y_train, x_test, y_test = split(x, y, params["test_fraction"], rng)
    out.log(f"{len(y_train)} training and {len(y_test)} test points, separation {params['class_separation']:g}")

    w, b = np.zeros(2), 0.0
    for epoch in range(1, epochs + 1):
        p = sigmoid(x_train @ w + b)
        loss = cross_entropy(p, y_train) + 0.5 * l2 * float(w @ w)
        if not np.isfinite(loss) or not np.all(np.isfinite(w)):
            out.log(f"Diverged at epoch {epoch}: the loss is no longer finite. Stopped.")
            out.final("diverged", 1)
            return
        out.metric("train_loss", epoch, loss)
        out.metric("test_accuracy", epoch, accuracy(sigmoid(x_test @ w + b), y_test))
        error = p - y_train
        w = w - lr * (x_train.T @ error / len(y_train) + l2 * w)
        b = b - lr * float(error.mean())
        if epoch % max(1, epochs // 20) == 0:
            out.progress(epoch / epochs)

    p_test = sigmoid(x_test @ w + b)
    out.final("test_accuracy", accuracy(p_test, y_test))
    out.final("train_accuracy", accuracy(sigmoid(x_train @ w + b), y_train))
    out.final("test_loss", cross_entropy(p_test, y_test))
    out.final("diverged", 0)
    out.log(f"Weights ({w[0]:.4g}, {w[1]:.4g}), bias {b:.4g}")
