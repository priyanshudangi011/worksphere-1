from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_analytics_summary_counts_projects_and_tasks() -> None:
    response = client.post(
        "/analytics/summary",
        json={
            "organization_id": "org-1",
            "projects": [
                {
                    "status": "ACTIVE",
                    "tasks": [
                        {"status": "DONE", "due_date": "2099-01-01"},
                        {"status": "IN_PROGRESS", "due_date": None},
                    ],
                },
                {"status": "PLANNING", "tasks": []},
            ],
        },
    )

    assert response.status_code == 200
    assert response.json() == {
        "project_count": 2,
        "active_project_count": 1,
        "task_count": 2,
        "completed_task_count": 1,
        "overdue_task_count": 0,
        "task_completion_rate": 50.0,
    }


def test_analytics_rejects_unexpected_fields() -> None:
    response = client.post(
        "/analytics/summary",
        json={"organization_id": "org-1", "projects": [], "admin": True},
    )

    assert response.status_code == 422
