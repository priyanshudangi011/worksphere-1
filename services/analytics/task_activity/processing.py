"""Validate CSV snapshots and produce bounded-memory task reports."""

import csv
import json
import re
import sqlite3
from collections.abc import Iterable, Iterator
from contextlib import closing
from dataclasses import dataclass
from datetime import UTC, date, datetime
from itertools import groupby
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import TextIO

from .domain import TaskStatus, completion_rate, is_overdue

INPUT_FIELDS = (
    "organization_id", "task_id", "assignee_id", "status",
    "created_at", "updated_at", "due_date", "completed_at",
)
ASSIGNEE_FIELDS = (
    "assignee_id", "task_count", "open_tasks", "completed_tasks", "overdue_tasks",
    "completion_rate", "completed_with_cycle_time", "average_cycle_time_hours",
    "completed_with_due_date", "on_time_completed_tasks", "on_time_completion_rate",
)
OVERDUE_FIELDS = ("task_id", "assignee_id", "status", "due_date", "days_overdue")
ID_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,127}")
MAX_LINE_CHARS = 4096


class ExportError(ValueError):
    """Invalid export data or report options."""


class RowError(ExportError):
    """A malformed row that can be rejected without affecting the next line."""


def _lines(source: TextIO) -> Iterator[tuple[int, str | None]]:
    number = 0
    while line := source.readline(MAX_LINE_CHARS + 1):
        number += 1
        if len(line) <= MAX_LINE_CHARS:
            yield number, line
            continue
        # Discard the rest of an oversized physical line in bounded chunks.
        while not line.endswith("\n"):
            line = source.readline(MAX_LINE_CHARS + 1)
            if not line:
                break
        yield number, None


def _record(line: str | None) -> list[str]:
    if line is None:
        raise RowError("record exceeds the line size limit")
    try:
        return next(csv.reader([line], strict=True))
    except csv.Error:
        raise RowError("invalid CSV quoting") from None


def _timestamp(value: str, field: str) -> datetime:
    try:
        if "T" not in value:
            raise ValueError
        timestamp = datetime.fromisoformat(value)
        if timestamp.tzinfo is None:
            raise ValueError
        return timestamp.astimezone(UTC)
    except (ValueError, OverflowError):
        raise RowError(f"{field} must be an ISO 8601 timestamp with a timezone") from None


def _snapshot(values: list[str], header: list[str], organization_id: str, as_of: date):
    if len(values) != len(INPUT_FIELDS):
        raise RowError("wrong number of CSV fields")
    row = dict(zip(header, values, strict=True))
    if row["organization_id"] != organization_id:
        raise ExportError("record organization does not match the requested organization")
    if not ID_PATTERN.fullmatch(row["task_id"]) or (
        row["assignee_id"] and not ID_PATTERN.fullmatch(row["assignee_id"])
    ):
        raise RowError("invalid task or assignee ID")
    try:
        status = TaskStatus(row["status"])
    except ValueError:
        raise RowError("unknown task status") from None

    created = _timestamp(row["created_at"], "created_at")
    updated = _timestamp(row["updated_at"], "updated_at")
    if updated < created:
        raise RowError("updated_at precedes created_at")

    due_date = None
    if row["due_date"]:
        try:
            due_date = date.fromisoformat(row["due_date"])
            if due_date.isoformat() != row["due_date"]:
                raise ValueError
        except ValueError:
            raise RowError("due_date must be YYYY-MM-DD") from None

    completed = _timestamp(row["completed_at"], "completed_at") if row["completed_at"] else None
    if completed and (status != TaskStatus.DONE or not created <= completed <= updated):
        raise RowError("completed_at must describe a DONE task and fall between creation and update")
    if updated.date() > as_of:
        return None

    return (
        row["task_id"], updated.isoformat(timespec="microseconds"), row["assignee_id"], status.value,
        created.isoformat(timespec="microseconds"), due_date.isoformat() if due_date else None,
        completed.isoformat(timespec="microseconds") if completed else None,
        (completed - created).total_seconds() if completed else None,
        completed.date() <= due_date if completed and due_date else None,
        is_overdue(status, due_date, as_of),
    )


def _ingest(db: sqlite3.Connection, source: TextIO, rejected: TextIO,
            organization_id: str, as_of: date, skip_invalid: bool) -> dict[str, int]:
    lines = _lines(source)
    _, first = next(lines, (1, None))
    try:
        header = _record(first.removeprefix("\ufeff") if first is not None else None)
    except RowError:
        raise ExportError("CSV header is missing or malformed") from None
    if len(header) != len(INPUT_FIELDS) or set(header) != set(INPUT_FIELDS):
        raise ExportError("CSV header must contain each documented field exactly once")

    reject_writer = csv.writer(rejected, lineterminator="\n")
    reject_writer.writerow(("line", "reason"))
    counts = dict.fromkeys(("input_rows", "accepted_rows", "duplicate_rows",
                            "after_cutoff_rows", "rejected_rows"), 0)

    for number, line in lines:
        if line in ("\n", "\r\n", ""):
            continue
        counts["input_rows"] += 1
        try:
            snapshot = _snapshot(_record(line), header, organization_id, as_of)
            if snapshot is None:
                counts["after_cutoff_rows"] += 1
                continue
            inserted = db.execute(
                "INSERT INTO activity VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) "
                "ON CONFLICT(task_id, updated_at) DO NOTHING", snapshot,
            )
            if inserted.rowcount == 0:
                previous = db.execute(
                    "SELECT * FROM activity WHERE task_id = ? AND updated_at = ?", snapshot[:2]
                ).fetchone()
                if previous != snapshot:
                    raise RowError("conflicting snapshots for the same task and update timestamp")
                counts["duplicate_rows"] += 1
            else:
                counts["accepted_rows"] += 1
        except RowError as error:
            if not skip_invalid:
                raise ExportError(f"Line {number}: {error}") from None
            counts["rejected_rows"] += 1
            reject_writer.writerow((number, str(error)))
        except ExportError as error:
            raise ExportError(f"Line {number}: {error}") from None
    return counts


@dataclass
class _Metrics:
    total: int = 0
    completed: int = 0
    overdue: int = 0
    timed: int = 0
    cycle_seconds: float = 0
    with_deadline: int = 0
    on_time: int = 0

    def add(self, status: str, cycle: float | None, on_time: int | None, overdue: int) -> None:
        self.total += 1
        self.completed += status == TaskStatus.DONE
        self.overdue += overdue
        if cycle is not None:
            self.timed += 1
            self.cycle_seconds += cycle
        if on_time is not None:
            self.with_deadline += 1
            self.on_time += on_time

    def result(self) -> dict[str, int | float | None]:
        return {
            "task_count": self.total,
            "open_tasks": self.total - self.completed,
            "completed_tasks": self.completed,
            "overdue_tasks": self.overdue,
            "completion_rate": completion_rate(self.completed, self.total),
            "completed_with_cycle_time": self.timed,
            "average_cycle_time_hours": round(self.cycle_seconds / self.timed / 3600, 2) if self.timed else None,
            "completed_with_due_date": self.with_deadline,
            "on_time_completed_tasks": self.on_time,
            "on_time_completion_rate": completion_rate(self.on_time, self.with_deadline) if self.with_deadline else None,
        }


def _assignees(db: sqlite3.Connection, overall: _Metrics) -> Iterator[dict]:
    rows = db.execute("SELECT assignee_id, status, cycle_seconds, on_time, overdue FROM latest ORDER BY assignee_id")
    for assignee, grouped in groupby(rows, key=lambda row: row[0]):
        metrics = _Metrics()
        for _, *values in grouped:
            metrics.add(*values)
            overall.add(*values)
        yield {"assignee_id": assignee or None, **metrics.result()}


def _overdue(db: sqlite3.Connection, as_of: date) -> Iterator[dict]:
    for task, assignee, status, due in db.execute("""
        SELECT task_id, assignee_id, status, due_date FROM latest
        WHERE overdue = 1 ORDER BY due_date, task_id
    """):
        yield {
            "task_id": task, "assignee_id": assignee or None, "status": status, "due_date": due,
            "days_overdue": (as_of - date.fromisoformat(due)).days,
        }


def _write_rows(report: TextIO, path: Path, fields: tuple[str, ...], rows: Iterable[dict]) -> None:
    with path.open("w", encoding="utf-8", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=fields, lineterminator="\n")
        writer.writeheader()
        report.write("[")
        for index, row in enumerate(rows):
            writer.writerow(row)
            report.write(",\n" if index else "\n")
            report.write(json.dumps(row))
        report.write("\n]")


def _write_reports(db: sqlite3.Connection, path: Path, organization_id: str, as_of: date,
                   counts: dict[str, int]) -> dict:
    overall = _Metrics()
    with (path / "report.json").open("w", encoding="utf-8", newline="\n") as report:
        report.write(f'{{"organization_id": {json.dumps(organization_id)}, "as_of_date": "{as_of}",\n"assignees": ')
        _write_rows(report, path / "assignees.csv", ASSIGNEE_FIELDS, _assignees(db, overall))
        report.write(',\n"overdue_tasks": ')
        _write_rows(report, path / "overdue.csv", OVERDUE_FIELDS, _overdue(db, as_of))
        summary = {**counts, "superseded_rows": counts["accepted_rows"] - overall.total, **overall.result()}
        report.write(',\n"summary": ')
        json.dump(summary, report)
        report.write("}\n")
    with (path / "summary.csv").open("w", encoding="utf-8", newline="") as output:
        writer = csv.writer(output, lineterminator="\n")
        writer.writerow(("organization_id", "as_of_date", *summary))
        writer.writerow((organization_id, as_of, *summary.values()))
    return summary


def process_export(source: TextIO, output: Path, *, organization_id: str, as_of: date,
                   skip_invalid: bool = False) -> dict:
    """Process one tenant's export and publish reports in a new directory."""
    if not ID_PATTERN.fullmatch(organization_id):
        raise ExportError("invalid organization ID")
    output = Path(output)
    if output.exists() or output.is_symlink():
        raise FileExistsError("report output directory already exists")
    output.parent.mkdir(parents=True, exist_ok=True)

    with TemporaryDirectory(prefix=".task-activity-", dir=output.parent) as temporary:
        work = Path(temporary)
        reports = work / "reports"
        reports.mkdir(mode=0o700)
        with closing(sqlite3.connect(work / "activity.sqlite")) as db:
            db.executescript("""
                PRAGMA temp_store = FILE;
                PRAGMA cache_size = -2048;
                CREATE TABLE activity (
                    task_id TEXT NOT NULL, updated_at TEXT NOT NULL, assignee_id TEXT NOT NULL,
                    status TEXT NOT NULL, created_at TEXT NOT NULL, due_date TEXT, completed_at TEXT,
                    cycle_seconds REAL, on_time INTEGER, overdue INTEGER NOT NULL,
                    PRIMARY KEY (task_id, updated_at)
                ) WITHOUT ROWID;
            """)
            with (reports / "rejected.csv").open("w", encoding="utf-8", newline="") as rejected:
                counts = _ingest(db, source, rejected, organization_id, as_of, skip_invalid)
            db.executescript("""
                CREATE TABLE latest AS
                SELECT task_id, assignee_id, status, due_date, cycle_seconds, on_time, overdue
                FROM activity
                JOIN (SELECT task_id, MAX(updated_at) AS updated_at FROM activity GROUP BY task_id)
                USING (task_id, updated_at);
                CREATE INDEX latest_assignee ON latest (assignee_id);
            """)
            summary = _write_reports(db, reports, organization_id, as_of, counts)
        if output.exists() or output.is_symlink():
            raise FileExistsError("report output directory already exists")
        reports.rename(output)
        return summary
