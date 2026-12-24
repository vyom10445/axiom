"""A one-hidden-layer network on two moons (template "two_moons_mlp", v1)."""

import numpy as np

from ._data import accuracy, cross_entropy, sigmoid, split


def moons(n: int, noise: float, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    """Two interleaved half circles, as in the common "two moons" toy dataset."""
    y = (np.arange(n) % 2).astype(float)
    t = rng.uniform(0, np.pi, n)
    x = np.where(y[:, None] == 0, np.c_[np.cos(t), np.sin(t)], np.c_[1 - np.cos(t), 0.5 - np.sin(t)])
    return x + noise * rng.standard_normal((n, 2)), y


ACTIVATIONS = {
    "tanh": (np.tanh, lambda a: 1 - a * a),
    "relu": (lambda z: np.maximum(z, 0), lambda a: (a > 0).astype(float)),
    "sigmoid": (sigmoid, lambda a: a * (1 - a)),
}


def run(params: dict, out) -> None:
    rng = np.random.default_rng(params["seed"])
    x, y = moons(params["samples"], params["noise"], rng)
    x_train, y_train, x_test, y_test = split(x, y, params["test_fraction"], rng)
    h, epochs, lr = params["hidden_units"], params["epochs"], params["learning_rate"]
    act, d_act = ACTIVATIONS[params["activation"]]
    out.log(f"{len(y_train)} training and {len(y_test)} test points; 2 → {h} ({params['activation']}) → 1")

    # Glorot-uniform initialization.
    w1 = rng.uniform(-1, 1, (2, h)) * np.sqrt(6 / (2 + h))
    w2 = rng.uniform(-1, 1, (h, 1)) * np.sqrt(6 / (h + 1))
    b1, b2 = np.zeros(h), np.zeros(1)

    def forward(inputs: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        hidden = act(inputs @ w1 + b1)
        return hidden, sigmoid(hidden @ w2 + b2)[:, 0]

    for epoch in range(1, epochs + 1):
        hidden, p = forward(x_train)
        loss = cross_entropy(p, y_train)
        if not np.isfinite(loss) or not np.all(np.isfinite(w1)):
            out.log(f"Diverged at epoch {epoch}: the loss is no longer finite. Stopped.")
            out.final("diverged", 1)
            return
        out.metric("train_loss", epoch, loss)
        if epoch % 10 == 0 or epoch == epochs:
            out.metric("test_accuracy", epoch, accuracy(forward(x_test)[1], y_test))
        # Backpropagation of the mean cross-entropy through sigmoid output and hidden layer.
        d_out = (p - y_train)[:, None] / len(y_train)
        d_hidden = (d_out @ w2.T) * d_act(hidden)
        w2 -= lr * hidden.T @ d_out
        b2 -= lr * d_out.sum(axis=0)
        w1 -= lr * x_train.T @ d_hidden
        b1 -= lr * d_hidden.sum(axis=0)
        if epoch % max(1, epochs // 20) == 0:
            out.progress(epoch / epochs)

    p_test = forward(x_test)[1]
    out.final("test_accuracy", accuracy(p_test, y_test))
    out.final("train_accuracy", accuracy(forward(x_train)[1], y_train))
    out.final("test_loss", cross_entropy(p_test, y_test))
    out.final("diverged", 0)
