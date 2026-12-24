"""Run one predefined template in a limited child process (Session 4.8, ARCHITECTURE §6.20).

What the child gets, and why:
- **A separate process**, never this one: a template that crashes, hangs or eats memory
  can't take the API or the worker down with it.
- **Python's isolated mode** (`-I`): it ignores PYTHON* environment variables and the user's
  site-packages, and doesn't put its script's folder on sys.path.
- **An environment with only SYSTEMROOT** (Windows needs it to start a process) and a few
  thread limits: no GEMINI_API_KEY, no DATABASE_URL, no PATH. Nothing is inherited.
- **An empty temporary working folder**, deleted afterwards.
- **A Windows Job Object** (`ctypes`, no dependency), assigned while the child is still
  suspended, so nothing runs before the limits apply:
    - memory: the job's committed memory is capped (allocations beyond fail);
    - CPU time: the job is terminated past its user-mode CPU budget;
    - processes: at most two (the venv's launcher starts the real interpreter as a child),
      so a template can't start other programs;
    - kill on close: if the worker dies, the child dies with it.
- **A wall-clock timeout**, enforced here (CPU limits don't catch a sleeping process).
- **Bounded output**: lines, bytes and line length are capped; anything beyond is a failure.

What this is *not*: a sandbox for untrusted code. The child runs as the same Windows user,
can read what that user can read, and can open network connections; a Job Object limits
resources, not access. That is acceptable only because the code is Axiom's own templates,
selected by id, with validated parameters. Running user-supplied code needs real isolation
(a VM or a kernel-level sandbox), which this machine doesn't provide (ARCHITECTURE §8).
"""

import ctypes
import json
import os
import queue
import subprocess
import sys
import tempfile
import threading
import time
from collections.abc import Callable
from ctypes import wintypes
from dataclasses import dataclass, field
from pathlib import Path

RUNNER = Path(__file__).resolve().parent / "runner.py"


@dataclass(frozen=True)
class Limits:
    wall_seconds: float = 60.0
    cpu_seconds: float = 60.0
    memory_mb: int = 512
    processes: int = 2  # the venv launcher + the interpreter it starts
    max_output_bytes: int = 4_000_000
    max_line_bytes: int = 4_096
    max_lines: int = 60_000

    def as_dict(self) -> dict:
        return {"wall_seconds": self.wall_seconds, "cpu_seconds": self.cpu_seconds, "memory_mb": self.memory_mb, "processes": self.processes}


@dataclass
class Outcome:
    """How the child ended. `failure` is None only for a clean exit (code 0)."""

    exit_code: int | None
    failure: str | None  # timeout | cpu_limit | memory_limit | crashed | output_limit | cancelled | start_failed
    detail: str = ""
    stderr_tail: str = ""
    duration_seconds: float = 0.0
    peak_memory_mb: float | None = None
    lines: list[str] = field(default_factory=list)


# --- Windows Job Objects (kernel32 through ctypes) -----------------------------

JOB_OBJECT_LIMIT_ACTIVE_PROCESS = 0x00000008
JOB_OBJECT_LIMIT_JOB_TIME = 0x00000004
JOB_OBJECT_LIMIT_JOB_MEMORY = 0x00000200
JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION = 0x00000400
JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000
JobObjectBasicAccountingInformation = 1
JobObjectExtendedLimitInformation = 9
CREATE_SUSPENDED = 0x00000004
CREATE_NO_WINDOW = 0x08000000
CREATE_NEW_PROCESS_GROUP = 0x00000200


class IO_COUNTERS(ctypes.Structure):
    _fields_ = [(n, ctypes.c_ulonglong) for n in ("ReadOperationCount", "WriteOperationCount", "OtherOperationCount", "ReadTransferCount", "WriteTransferCount", "OtherTransferCount")]


class JOBOBJECT_BASIC_LIMIT_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("PerProcessUserTimeLimit", ctypes.c_longlong),
        ("PerJobUserTimeLimit", ctypes.c_longlong),
        ("LimitFlags", wintypes.DWORD),
        ("MinimumWorkingSetSize", ctypes.c_size_t),
        ("MaximumWorkingSetSize", ctypes.c_size_t),
        ("ActiveProcessLimit", wintypes.DWORD),
        ("Affinity", ctypes.c_size_t),
        ("PriorityClass", wintypes.DWORD),
        ("SchedulingClass", wintypes.DWORD),
    ]


class JOBOBJECT_EXTENDED_LIMIT_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("BasicLimitInformation", JOBOBJECT_BASIC_LIMIT_INFORMATION),
        ("IoInfo", IO_COUNTERS),
        ("ProcessMemoryLimit", ctypes.c_size_t),
        ("JobMemoryLimit", ctypes.c_size_t),
        ("PeakProcessMemoryUsed", ctypes.c_size_t),
        ("PeakJobMemoryUsed", ctypes.c_size_t),
    ]


class JOBOBJECT_BASIC_ACCOUNTING_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("TotalUserTime", ctypes.c_longlong),
        ("TotalKernelTime", ctypes.c_longlong),
        ("ThisPeriodTotalUserTime", ctypes.c_longlong),
        ("ThisPeriodTotalKernelTime", ctypes.c_longlong),
        ("TotalPageFaultCount", wintypes.DWORD),
        ("TotalProcesses", wintypes.DWORD),
        ("ActiveProcesses", wintypes.DWORD),
        ("TotalTerminatedProcesses", wintypes.DWORD),
    ]


class _Job:
    """One Job Object with Axiom's limits. Closing its handle kills whatever is still in it."""

    def __init__(self, limits: Limits) -> None:
        self.k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        self.k32.CreateJobObjectW.restype = wintypes.HANDLE
        self.handle = self.k32.CreateJobObjectW(None, None)
        if not self.handle:
            raise OSError(ctypes.get_last_error(), "CreateJobObject failed")
        info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION()
        basic = info.BasicLimitInformation
        basic.LimitFlags = (
            JOB_OBJECT_LIMIT_ACTIVE_PROCESS
            | JOB_OBJECT_LIMIT_JOB_TIME
            | JOB_OBJECT_LIMIT_JOB_MEMORY
            | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION
            | JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        )
        basic.ActiveProcessLimit = limits.processes
        basic.PerJobUserTimeLimit = int(limits.cpu_seconds * 10_000_000)  # 100-nanosecond units
        info.JobMemoryLimit = limits.memory_mb * 1024 * 1024
        if not self.k32.SetInformationJobObject(self.handle, JobObjectExtendedLimitInformation, ctypes.byref(info), ctypes.sizeof(info)):
            raise OSError(ctypes.get_last_error(), "SetInformationJobObject failed")

    def assign(self, process_handle: int) -> None:
        if not self.k32.AssignProcessToJobObject(self.handle, wintypes.HANDLE(process_handle)):
            raise OSError(ctypes.get_last_error(), "AssignProcessToJobObject failed")

    def cpu_seconds(self) -> float:
        info = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION()
        self.k32.QueryInformationJobObject(self.handle, JobObjectBasicAccountingInformation, ctypes.byref(info), ctypes.sizeof(info), None)
        return info.TotalUserTime / 10_000_000

    def peak_memory_mb(self) -> float:
        info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION()
        self.k32.QueryInformationJobObject(self.handle, JobObjectExtendedLimitInformation, ctypes.byref(info), ctypes.sizeof(info), None)
        return info.PeakJobMemoryUsed / (1024 * 1024)

    def terminate(self) -> None:
        self.k32.TerminateJobObject(self.handle, 1)

    def close(self) -> None:
        self.k32.CloseHandle(self.handle)


def _resume(process_handle: int) -> None:
    """Resume a process started with CREATE_SUSPENDED (its first thread)."""
    ntdll = ctypes.WinDLL("ntdll")
    status = ntdll.NtResumeProcess(wintypes.HANDLE(process_handle))
    if status != 0:
        raise OSError(status, "NtResumeProcess failed")


def child_environment() -> dict[str, str]:
    """The child's whole environment: what Windows needs to start it, and single-threaded math
    (so the CPU budget and run time don't depend on the machine's core count)."""
    return {
        "SYSTEMROOT": os.environ.get("SYSTEMROOT", r"C:\Windows"),
        "OMP_NUM_THREADS": "1",
        "OPENBLAS_NUM_THREADS": "1",
        "MKL_NUM_THREADS": "1",
        "PYTHONHASHSEED": "0",
    }


def run_job(
    job: dict,
    *,
    limits: Limits = Limits(),
    on_line: Callable[[str], None] | None = None,
    should_stop: Callable[[], bool] | None = None,
    runner: Path = RUNNER,
    tick_seconds: float = 0.25,
) -> Outcome:
    """Run `job` ({template, parameters}) in a limited child; return how it ended.

    `on_line` receives each stdout line as it arrives (the worker parses and validates them);
    `should_stop` is polled about once a second (a cancellation). `runner` is replaceable
    only so tests can check the limits with a misbehaving child.
    """
    if sys.platform != "win32":
        # The limits below are Windows Job Objects. On Linux the equivalent (rlimits, a
        # cgroup, a separate user) hasn't been built or verified, so nothing runs unlimited.
        return Outcome(None, "start_failed", "Execution limits are implemented for Windows only.")

    started = time.monotonic()
    workdir = tempfile.TemporaryDirectory(prefix="axiom-run-")
    job_object = _Job(limits)
    try:
        try:
            child = subprocess.Popen(
                [sys.executable, "-I", "-X", "utf8", str(runner)],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                cwd=workdir.name,
                env=child_environment(),
                creationflags=CREATE_SUSPENDED | CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP,
            )
        except OSError as error:
            return Outcome(None, "start_failed", f"Couldn't start the child process: {error}")
        try:
            job_object.assign(int(child._handle))  # before it runs a single instruction
            _resume(int(child._handle))
        except OSError as error:
            child.kill()
            child.wait()
            return Outcome(None, "start_failed", f"Couldn't apply the limits: {error}")

        lines: queue.Queue[str | None] = queue.Queue()
        overflow = threading.Event()
        stderr_chunks: list[bytes] = []

        def read_stdout() -> None:
            total = 0
            for raw in child.stdout:  # type: ignore[union-attr]
                total += len(raw)
                if total > limits.max_output_bytes or len(raw) > limits.max_line_bytes:
                    overflow.set()
                    break
                lines.put(raw.decode("utf-8", errors="replace").rstrip("\r\n"))
            lines.put(None)

        def read_stderr() -> None:
            # Keep only the last 16 kB: a traceback's end is what explains a crash.
            for raw in child.stderr:  # type: ignore[union-attr]
                stderr_chunks.append(raw)
                while sum(len(c) for c in stderr_chunks) > 16_384:
                    stderr_chunks.pop(0)

        readers = [threading.Thread(target=read_stdout, daemon=True), threading.Thread(target=read_stderr, daemon=True)]
        for reader in readers:
            reader.start()
        child.stdin.write(json.dumps(job).encode())  # type: ignore[union-attr]
        child.stdin.close()  # type: ignore[union-attr]

        collected: list[str] = []
        failure: str | None = None
        detail = ""
        next_check = time.monotonic() + 1.0
        stream_open = True
        while stream_open or child.poll() is None:
            try:
                line = lines.get(timeout=tick_seconds)
                if line is None:
                    stream_open = False
                else:
                    collected.append(line)
                    if len(collected) > limits.max_lines:
                        overflow.set()
                    elif on_line:
                        on_line(line)
            except queue.Empty:
                pass
            if overflow.is_set():
                failure, detail = "output_limit", "The child wrote more output than allowed."
                break
            elapsed = time.monotonic() - started
            if elapsed > limits.wall_seconds:
                failure, detail = "timeout", f"Stopped after {limits.wall_seconds:g} s (the time limit)."
                break
            if should_stop and time.monotonic() >= next_check:
                next_check = time.monotonic() + 1.0
                if should_stop():
                    failure, detail = "cancelled", "Cancelled while running."
                    break
            if not stream_open and child.poll() is None:
                time.sleep(0.05)

        if failure:
            job_object.terminate()
        exit_code = child.wait(timeout=10)
        for reader in readers:
            reader.join(timeout=2)
        stderr_tail = b"".join(stderr_chunks).decode("utf-8", errors="replace")
        cpu, peak = job_object.cpu_seconds(), job_object.peak_memory_mb()

        if failure is None and exit_code != 0:
            # Why did it stop? The job's own accounting says which limit was hit.
            if cpu >= limits.cpu_seconds * 0.98:
                failure, detail = "cpu_limit", f"Stopped after {limits.cpu_seconds:g} s of CPU time (the CPU limit)."
            elif "MemoryError" in stderr_tail or peak >= limits.memory_mb * 0.95:
                failure, detail = "memory_limit", f"Ran out of its {limits.memory_mb} MB memory limit."
            else:
                failure, detail = "crashed", f"The template stopped with exit code {exit_code}."
        return Outcome(
            exit_code=exit_code,
            failure=failure,
            detail=detail,
            stderr_tail=stderr_tail,
            duration_seconds=round(time.monotonic() - started, 3),
            peak_memory_mb=round(peak, 1),
            lines=collected,
        )
    finally:
        job_object.close()  # KILL_ON_JOB_CLOSE: nothing outlives this call
        workdir.cleanup()
