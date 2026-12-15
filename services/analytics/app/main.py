import re
from dataclasses import dataclass
from datetime import date, datetime, timezone
from enum import StrEnum
from hmac import compare_digest
from os import getenv
from typing import Annotated

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator
from task_activity.domain import TaskStatus, completion_rate, is_overdue

app = FastAPI(title="WorkSphere Analytics", version="0.1.0")
service_bearer = HTTPBearer(auto_error=False, scheme_name="AnalyticsServiceBearer")
SERVICE_SECRET_PATTERN = re.compile(r"[A-Za-z0-9_-]{32,128}")


def configured_service_secret() -> str | None:
    secret = getenv("ANALYTICS_SERVICE_SECRET")
    if secret is None or not 32 <= len(secret) <= 128 or not SERVICE_SECRET_PATTERN.fullmatch(secret):
        return None
    return secret


def require_service_auth(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(service_bearer)],
) -> None:
    secret = configured_service_secret()
    if secret is None:
        raise HTTPException(status_code=503, detail="Analytics service is unavailable.")

    if (
        len(request.headers.getlist("authorization")) != 1
        or credentials is None
        or not SERVICE_SECRET_PATTERN.fullmatch(credentials.credentials)
        or not compare_digest(credentials.credentials, secret)
    ):
        raise HTTPException(
            status_code=401,
            detail="Service authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )


analytics_router = APIRouter(
    prefix="/analytics",
    dependencies=[Depends(require_service_auth)],
    responses={
        401: {"description": "Invalid or missing service credentials"},
        503: {"description": "Service credentials are unavailable"},
    },
)


class ProjectStatus(StrEnum):
    PLANNING = "PLANNING"
    ACTIVE = "ACTIVE"
    ON_HOLD = "ON_HOLD"
    COMPLETED = "COMPLETED"
    ARCHIVED = "ARCHIVED"


class TaskInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: TaskStatus
    due_date: date | None = None
    assignee_id: Annotated[str, Field(min_length=1, max_length=128, pattern=r"^\S+$")] | None = None
    created_at: AwareDatetime | None = None
    completed_at: AwareDatetime | None = None

    @model_validator(mode="after")
    def validate_completion(self) -> "TaskInput":
        if self.completed_at is not None and (
            self.status != TaskStatus.DONE
            or self.created_at is None
            or self.completed_at < self.created_at
        ):
            raise ValueError("Completion requires a DONE task and a creation timestamp at or before completion.")
        return self


class ProjectInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: ProjectStatus
    tasks: list[TaskInput] = Field(max_length=1000)


class AnalyticsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    organization_id: str = Field(min_length=1, max_length=128)
    projects: list[ProjectInput] = Field(max_length=500)


class CycleTime(BaseModel):
    completed_with_cycle_time: int
    average_cycle_time_hours: float | None


class AssigneeWorkload(CycleTime):
    assignee_id: str | None
    task_count: int
    open_task_count: int
    completed_task_count: int
    overdue_task_count: int


class AnalyticsSummary(CycleTime):
    project_count: int
    active_project_count: int
    task_count: int
    completed_task_count: int
    overdue_task_count: int
    task_completion_rate: float
    workload_by_assignee: list[AssigneeWorkload]


@dataclass
class TaskTotals:
    tasks: int = 0
    completed: int = 0
    overdue: int = 0
    timed: int = 0
    cycle_seconds: float = 0

    def add(self, task: TaskInput, as_of: date) -> None:
        self.tasks += 1
        self.completed += task.status == TaskStatus.DONE
        self.overdue += is_overdue(task.status, task.due_date, as_of)
        if task.created_at is not None and task.completed_at is not None:
            self.timed += 1
            self.cycle_seconds += (task.completed_at - task.created_at).total_seconds()

    @property
    def average_cycle_time_hours(self) -> float | None:
        return round(self.cycle_seconds / self.timed / 3600, 2) if self.timed else None


def summarize(payload: AnalyticsInput, as_of: date) -> AnalyticsSummary:
    total = TaskTotals()
    assignees: dict[str | None, TaskTotals] = {}
    for project in payload.projects:
        for task in project.tasks:
            total.add(task, as_of)
            if task.assignee_id not in assignees:
                assignees[task.assignee_id] = TaskTotals()
            assignees[task.assignee_id].add(task, as_of)

    return AnalyticsSummary(
        project_count=len(payload.projects),
        active_project_count=sum(project.status == ProjectStatus.ACTIVE for project in payload.projects),
        task_count=total.tasks,
        completed_task_count=total.completed,
        overdue_task_count=total.overdue,
        task_completion_rate=completion_rate(total.completed, total.tasks),
        completed_with_cycle_time=total.timed,
        average_cycle_time_hours=total.average_cycle_time_hours,
        workload_by_assignee=[
            AssigneeWorkload(
                assignee_id=assignee_id,
                task_count=counts.tasks,
                open_task_count=counts.tasks - counts.completed,
                completed_task_count=counts.completed,
                overdue_task_count=counts.overdue,
                completed_with_cycle_time=counts.timed,
                average_cycle_time_hours=counts.average_cycle_time_hours,
            )
            for assignee_id, counts in sorted(assignees.items(), key=lambda item: (item[0] is None, item[0] or ""))
        ],
    )


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "worksphere-analytics"}


@app.get("/ready", responses={503: {"description": "Analytics is unavailable."}})
async def ready() -> JSONResponse:
    # The service calculates from request snapshots and has no network dependencies.
    # Checking its required config uses only an environment lookup and at most 128 characters.
    configured = configured_service_secret() is not None
    return JSONResponse(
        status_code=200 if configured else 503,
        content={"status": "ready" if configured else "unavailable", "service": "worksphere-analytics"},
        headers={"Cache-Control": "no-store"},
    )


@analytics_router.post("/summary")
def analytics_summary(payload: AnalyticsInput) -> AnalyticsSummary:
    return summarize(payload, datetime.now(timezone.utc).date())


app.include_router(analytics_router)
