"""Generate a deterministic export, time processing, and check report totals."""

import argparse
import csv
import json
import sys
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

from task_activity import process_export
from task_activity.processing import INPUT_FIELDS

AS_OF = date(2026, 10, 11)
ORGANIZATION = "benchmark-org"
CREATED = "2026-10-09T08:00:00Z"


def _peak_rss_mib() -> float:
    if sys.platform != "win32":
        import resource

        scale = 1024**2 if sys.platform == "darwin" else 1024
        return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / scale

    import ctypes
    from ctypes import wintypes

    class ProcessMemoryCounters(ctypes.Structure):
        _fields_ = [
            ("cb", wintypes.DWORD), ("page_faults", wintypes.DWORD),
            ("peak_working_set", ctypes.c_size_t), ("working_set", ctypes.c_size_t),
            ("quota_peak_paged_pool", ctypes.c_size_t), ("quota_paged_pool", ctypes.c_size_t),
            ("quota_peak_non_paged_pool", ctypes.c_size_t), ("quota_non_paged_pool", ctypes.c_size_t),
            ("pagefile_usage", ctypes.c_size_t), ("peak_pagefile_usage", ctypes.c_size_t),
        ]

    current_process = ctypes.windll.kernel32.GetCurrentProcess
    current_process.restype = wintypes.HANDLE
    memory_info = ctypes.windll.psapi.GetProcessMemoryInfo
    memory_info.argtypes = (wintypes.HANDLE, ctypes.POINTER(ProcessMemoryCounters), wintypes.DWORD)
    memory_info.restype = wintypes.BOOL
    counters = ProcessMemoryCounters()
    counters.cb = ctypes.sizeof(counters)
    if not memory_info(current_process(), ctypes.byref(counters), counters.cb):
        raise ctypes.WinError()
    return counters.peak_working_set / 1024**2


def _generate(path: Path, tasks: int) -> None:
    cases = (
        ("DONE", "2026-10-10", "2026-10-10T08:00:00Z"),
        ("BLOCKED", "2026-10-10", ""),
        ("TODO", "2026-10-12", ""),
        ("DONE", "2026-10-10", "2026-10-11T08:00:00Z"),
    )
    with path.open("w", encoding="utf-8", newline="") as output:
        writer = csv.writer(output)
        writer.writerow(INPUT_FIELDS)
        for index in range(tasks - 1, -1, -1):
            status, due, completed = cases[index % len(cases)]
            writer.writerow((ORGANIZATION, f"task-{index}", f"member-{index}", status,
                             CREATED, "2026-10-11T09:00:00Z", due, completed))
        for index in range(tasks):
            writer.writerow((ORGANIZATION, f"task-{index}", "", "TODO",
                             CREATED, CREATED, "", ""))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tasks", type=int, default=100_000, help="Two input snapshots per task")
    args = parser.parse_args()
    if args.tasks < 4:
        parser.error("--tasks must be at least 4")

    with TemporaryDirectory(prefix="worksphere-activity-benchmark-") as temporary:
        source_path = Path(temporary) / "activity.csv"
        destination = Path(temporary) / "report"
        _generate(source_path, args.tasks)
        baseline = _peak_rss_mib()
        start = perf_counter()
        with source_path.open(encoding="utf-8", newline=None) as source:
            summary = process_export(source, destination, organization_id=ORGANIZATION, as_of=AS_OF)
        elapsed = perf_counter() - start
        peak = _peak_rss_mib()

        on_time, overdue, _, late = ((args.tasks + 3 - offset) // 4 for offset in range(4))
        completed = on_time + late
        expected = {
            "task_count": args.tasks,
            "input_rows": args.tasks * 2,
            "accepted_rows": args.tasks * 2,
            "superseded_rows": args.tasks,
            "completed_tasks": completed,
            "overdue_tasks": overdue,
            "completion_rate": round(100 * completed / args.tasks, 2),
            "on_time_completed_tasks": on_time,
            "average_cycle_time_hours": round((24 * on_time + 48 * late) / completed, 2),
        }
        if any(summary[field] != expected_value for field, expected_value in expected.items()):
            raise SystemExit("Benchmark summary differs from expected totals")
        with (destination / "overdue.csv").open(newline="", encoding="utf-8") as output:
            if sum(1 for _ in csv.DictReader(output)) != overdue:
                raise SystemExit("Benchmark overdue CSV differs from expected totals")

        print(json.dumps({
            "tasks": args.tasks, "input_rows": args.tasks * 2,
            "input_mib": round(source_path.stat().st_size / 1024**2, 2),
            "seconds": round(elapsed, 2), "rows_per_second": round(args.tasks * 2 / elapsed),
            "baseline_peak_rss_mib": round(baseline, 2), "peak_rss_mib": round(peak, 2),
            "correctness": "passed",
        }, indent=2))


if __name__ == "__main__":
    main()
