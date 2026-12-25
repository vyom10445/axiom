"""Limits on repeated attempts, against guessing passwords and mass sign-ups.

Counts live in this process's memory: they reset when the API restarts, and several API
processes would each keep their own. That's enough for one process; a deployment with more
needs a shared store.
"""

import math
import time
from collections import deque
from collections.abc import Callable
from threading import Lock

from app.services.errors import TooManyAttemptsError

PRUNE_ABOVE = 10_000  # keys kept before the expired ones are swept out


class Throttle:
    """At most `limit` attempts per key in any `window` seconds (a sliding window)."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._attempts: dict[str, tuple[float, deque[float]]] = {}
        self._lock = Lock()  # routes run in a thread pool

    def attempt(self, key: str, *, limit: int, window: float) -> None:
        """Count an attempt, or raise. Counted *before* the password is checked, so many
        attempts sent at the same moment can't all slip in under the limit."""
        now = self._clock()
        with self._lock:
            if len(self._attempts) > PRUNE_ABOVE:
                self._attempts = {k: (w, t) for k, (w, t) in self._attempts.items() if t and t[-1] > now - w}
            _, times = self._attempts.setdefault(key, (window, deque()))
            while times and times[0] <= now - window:
                times.popleft()
            if len(times) >= limit:
                raise TooManyAttemptsError(retry_after=max(1, math.ceil(times[0] + window - now)))
            times.append(now)

    def forgive(self, key: str) -> None:
        """Take back the latest attempt: it succeeded, so it wasn't a guess."""
        with self._lock:
            _, times = self._attempts.get(key, (0.0, deque()))
            if times:
                times.pop()
