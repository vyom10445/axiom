"""Gradient descent on a two-variable test function (template "gradient_descent", v1).

Every value comes from these equations; nothing is stored or looked up.
"""

import numpy as np

MINIMA = {"quadratic": np.array([0.0, 0.0]), "rosenbrock": np.array([1.0, 1.0])}
BLOW_UP = 1e8  # |x| beyond this, or a non-finite value, counts as divergence


def value(function: str, p: np.ndarray) -> float:
    x, y = p
    if function == "quadratic":
        return 0.5 * (x * x + 10.0 * y * y)
    return (1.0 - x) ** 2 + 100.0 * (y - x * x) ** 2


def gradient(function: str, p: np.ndarray) -> np.ndarray:
    x, y = p
    if function == "quadratic":
        return np.array([x, 10.0 * y])
    return np.array([-2.0 * (1.0 - x) - 400.0 * x * (y - x * x), 200.0 * (y - x * x)])


def run(params: dict, out) -> None:
    rng = np.random.default_rng(params["seed"])
    function, optimizer = params["function"], params["optimizer"]
    lr, beta, steps, noise = params["learning_rate"], params["momentum"], params["steps"], params["gradient_noise"]
    p = np.array([params["start_x"], params["start_y"]], dtype=float)
    velocity = np.zeros(2)
    m, v = np.zeros(2), np.zeros(2)
    out.log(f"{optimizer} on {function} from ({p[0]:g}, {p[1]:g}), learning rate {lr:g}, {steps} steps")
    out.metric("loss", 0, value(function, p))

    for step in range(1, steps + 1):
        g = gradient(function, p)
        if noise:
            g = g + noise * rng.standard_normal(2)
        if optimizer == "sgd":
            p = p - lr * g
        elif optimizer == "momentum":
            velocity = beta * velocity + g
            p = p - lr * velocity
        else:  # adam
            m = 0.9 * m + 0.1 * g
            v = 0.999 * v + 0.001 * g * g
            p = p - lr * (m / (1 - 0.9**step)) / (np.sqrt(v / (1 - 0.999**step)) + 1e-8)
        loss = value(function, p)
        if not np.all(np.isfinite(p)) or not np.isfinite(loss) or np.max(np.abs(p)) > BLOW_UP:
            out.log(f"Diverged at step {step}: the iterates left every finite bound. Stopped.")
            out.final("diverged", 1)
            return
        out.metric("loss", step, loss)
        if step % max(1, steps // 20) == 0:
            out.progress(step / steps)

    out.final("final_loss", loss)
    out.final("distance_to_minimum", float(np.linalg.norm(p - MINIMA[function])))
    out.final("diverged", 0)
    out.log(f"Finished at ({p[0]:.6g}, {p[1]:.6g}) with f = {loss:.6g}")
