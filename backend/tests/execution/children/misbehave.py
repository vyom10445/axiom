"""A deliberately misbehaving child for the sandbox's tests (never used by the app).
The job's "template" field picks the behaviour; it's passed through stdin like a real job."""

import json
import os
import subprocess
import sys
import time

job = json.loads(sys.stdin.read())
kind = job["template"]


def say(**event) -> None:
    print(json.dumps(event), flush=True)


if kind == "sleep":
    say(event="log", message="sleeping")
    time.sleep(60)
elif kind == "spin":
    while True:
        pass
elif kind == "memory":
    hoard = []
    while True:
        hoard.append(bytearray(32 * 1024 * 1024))
elif kind == "spawn":
    try:
        subprocess.run([sys.executable, "-c", "pass"], check=True, timeout=10)
        say(event="spawn", result="allowed")
    except Exception as error:  # noqa: BLE001
        say(event="spawn", result="refused", error=type(error).__name__)
elif kind == "inspect":
    say(event="inspect", env=sorted(os.environ), cwd=os.getcwd(), files=os.listdir("."), flags=sys.flags.isolated)
elif kind == "flood":
    while True:
        sys.stdout.write("x" * 1000 + "\n")
elif kind == "long_line":
    print("y" * 100_000, flush=True)
elif kind == "crash":
    say(event="log", message="about to fail")
    raise ValueError("a template bug")
elif kind == "ok":
    say(event="done")
