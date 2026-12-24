"""Generated datasets and shared helpers for the classification templates (numpy only)."""

import numpy as np


def split(x: np.ndarray, y: np.ndarray, test_fraction: float, rng: np.random.Generator):
    """A shuffled train/test split, then standardization with the training set's statistics."""
    order = rng.permutation(len(y))
    n_test = max(1, round(len(y) * test_fraction))
    test, train = order[:n_test], order[n_test:]
    mean, std = x[train].mean(axis=0), x[train].std(axis=0) + 1e-12
    return (x[train] - mean) / std, y[train], (x[test] - mean) / std, y[test]


def sigmoid(z: np.ndarray) -> np.ndarray:
    return 0.5 * (1.0 + np.tanh(0.5 * z))  # the same function, without overflow in exp


def cross_entropy(p: np.ndarray, y: np.ndarray) -> float:
    p = np.clip(p, 1e-12, 1 - 1e-12)
    return float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))


def accuracy(p: np.ndarray, y: np.ndarray) -> float:
    return float(np.mean((p >= 0.5) == (y == 1)))
