from datetime import date
from enum import StrEnum


class TaskStatus(StrEnum):
    TODO = "TODO"
    IN_PROGRESS = "IN_PROGRESS"
    IN_REVIEW = "IN_REVIEW"
    DONE = "DONE"
    BLOCKED = "BLOCKED"


def is_overdue(status: TaskStatus, due_date: date | None, as_of: date) -> bool:
    return status != TaskStatus.DONE and due_date is not None and due_date < as_of


def completion_rate(completed: int, total: int) -> float | int:
    return round(completed / total * 100, 2) if total else 0
