"""The child process's entry point (Session 4.8). Started by sandbox.py as

    python -I runner.py        (isolated: no environment-variable options, no user site,
                                no script directory on sys.path)

with an empty temporary folder as its working directory and only SYSTEMROOT in its
environment. It reads one job from stdin, `{"template": id, "parameters": {...}}`, runs
that predefined template, and writes one JSON object per line to stdout:

    {"event": "environment", "python": ..., "numpy": ..., "platform": ...}
    {"event": "log", "message": ...}
    {"event": "progress", "fraction": 0.4}
    {"event": "metric", "name": ..., "step": 12, "value": 0.31}
    {"event": "final", "name": ..., "value": 0.93}
    {"event": "done"}

Errors go to stderr with a non-zero exit code. Only templates in TEMPLATES can run: the
job names one by id, never a module path or code. The worker validates every line again.
"""

import importlib
import json
import math
import platform
import sys
from pathlib import Path

# Isolated mode leaves the script's folder off sys.path: add this package's folder, so the
# templates import as `templates.<module>` and nothing else from Axiom is reachable by name.
sys.path.insert(0, str(Path(__file__).resolve().parent))

from templates import TEMPLATES, validate_parameters  # noqa: E402


class Emitter:
    def __init__(self, stream) -> None:
        self.stream = stream

    def _write(self, event: dict) -> None:
        self.stream.write(json.dumps(event, allow_nan=False) + "\n")

    def log(self, message: str) -> None:
        self._write({"event": "log", "message": str(message)})
        self.stream.flush()

    def progress(self, fraction: float) -> None:
        self._write({"event": "progress", "fraction": max(0.0, min(1.0, float(fraction)))})
        self.stream.flush()

    def metric(self, name: str, step: int, value: float) -> None:
        if math.isfinite(value):  # a non-finite point is the template's bug, never written
            self._write({"event": "metric", "name": name, "step": int(step), "value": float(value)})

    def final(self, name: str, value: float) -> None:
        self._write({"event": "final", "name": name, "value": float(value)})


def main() -> int:
    job = json.loads(sys.stdin.read())
    template = TEMPLATES[job["template"]]
    parameters = validate_parameters(template, job["parameters"])
    import numpy  # after validation: a refused job costs no import

    out = Emitter(sys.stdout)
    out._write({"event": "environment", "python": platform.python_version(), "numpy": numpy.__version__, "platform": f"{platform.system()} {platform.machine()}"})
    module = importlib.import_module(f"templates.{template.module}")
    module.run(parameters, out)
    out._write({"event": "done"})
    sys.stdout.flush()
    return 0


if __name__ == "__main__":
    sys.exit(main())
