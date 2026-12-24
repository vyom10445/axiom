"""Controlled experiment execution (Session 4.8, docs/ARCHITECTURE.md §6.20).

Only Axiom's own predefined templates run here, never user-supplied code: the user
chooses parameters, which are validated against each template's declared bounds.

    templates/   the templates (numpy only) and their specifications; imports nothing from app
    runner.py    the child process's entry point: reads one job on stdin, writes JSON lines
    sandbox.py   starts the runner in a limited child process and reads its output

This package sits beside `storage/`: infrastructure that services use. The worker
(`app/commands/worker.py`, through `services/experiment_execution.py`) is the only caller;
the API process never starts an execution.
"""
