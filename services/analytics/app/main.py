from datetime import date
from enum import StrEnum

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field

app = FastAPI(title="WorkSphere Analytics", version="0.1.0")


class TaskStatus(StrEnum):
    TODO = "TODO"
    IN_PROGRESS = "IN_PROGRESS"
    IN_REVIEW = "IN_REVIEW"
    DONE = "DONE"
    BLOCKED = "BLOCKED"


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


class ProjectInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: ProjectStatus
    tasks: list[TaskInput] = Field(max_length=1000)


class AnalyticsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    organization_id: str = Field(min_length=1, max_length=128)
    projects: list[ProjectInput] = Field(max_length=500)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "worksphere-analytics"}


@app.post("/analytics/summary")
def analytics_summary(payload: AnalyticsInput) -> dict[str, int | float]:
    projects = payload.projects
    tasks = [task for project in projects for task in project.tasks]
    completed_tasks = sum(task.status == TaskStatus.DONE for task in tasks)
    overdue_tasks = sum(
        task.status != TaskStatus.DONE and task.due_date is not None and task.due_date < date.today()
        for task in tasks
    )
    active_projects = sum(project.status == ProjectStatus.ACTIVE for project in projects)

    return {
        "project_count": len(projects),
        "active_project_count": active_projects,
        "task_count": len(tasks),
        "completed_task_count": completed_tasks,
        "overdue_task_count": overdue_tasks,
        "task_completion_rate": round(completed_tasks / len(tasks) * 100, 2) if tasks else 0
    }
