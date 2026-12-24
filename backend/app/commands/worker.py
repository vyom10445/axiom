"""The execution worker: runs queued experiment templates, one at a time (Session 4.8, §6.20).

    uv run python -m app.commands.worker            # run until Ctrl+C
    uv run python -m app.commands.worker --once     # run what's queued now, then exit

A separate process from the API on purpose: the API only queues runs, so an execution can
never block, slow down or crash a request, and stopping the API never kills a run. Each
run executes in its own limited child process (app/execution/sandbox.py).

Every few seconds it writes a heartbeat (so the app can say "worker online") and fails
running runs whose worker vanished. Stopping it with Ctrl+C finishes nothing halfway: the
current child is killed (its Job Object closes) and that run is recorded as failed,
since its results would be incomplete.
"""

import argparse
import logging
import signal
import sys
import time

from app.db.session import session_scope
from app.services import experiment_execution as execution

POLL_SECONDS = 1.0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.commands.worker", description=__doc__.split("\n\n")[0])
    parser.add_argument("--once", action="store_true", help="run what is queued now, then exit")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    if sys.platform != "win32":
        print("The execution limits are implemented for Windows only (Job Objects); not starting.", file=sys.stderr)
        return 2

    stopping = {"now": False}

    def stop(*_: object) -> None:
        stopping["now"] = True

    signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGTERM, stop)

    with session_scope() as db:
        worker_id = execution.register_worker(db)
        recovered = execution.recover_stale(db)
    print(f"Worker started. {recovered} stale run(s) marked failed. Waiting for queued runs (Ctrl+C to stop).")
    last_beat = 0.0
    try:
        while not stopping["now"]:
            if time.monotonic() - last_beat >= execution.HEARTBEAT.total_seconds():
                with session_scope() as db:
                    execution.worker_heartbeat(db, worker_id)
                    execution.recover_stale(db)
                last_beat = time.monotonic()
            with session_scope() as db:
                claimed = execution.claim_next(db)
            if claimed is None:
                if args.once:
                    break
                time.sleep(POLL_SECONDS)
                continue
            print(f"Running {claimed.template.id} (run {claimed.run_id})")
            started = time.monotonic()
            status = execution.execute(
                session_scope, claimed, heartbeat=lambda: _beat(worker_id), shutting_down=lambda: stopping["now"]
            )
            print(f"  {status} in {time.monotonic() - started:.1f} s")
            last_beat = time.monotonic()
    finally:
        with session_scope() as db:
            execution.unregister_worker(db, worker_id)
        print("Worker stopped.")
    return 0


def _beat(worker_id) -> None:
    with session_scope() as db:
        execution.worker_heartbeat(db, worker_id)


if __name__ == "__main__":
    sys.exit(main())
