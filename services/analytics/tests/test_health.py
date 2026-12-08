from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_returns_service_status() -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "worksphere-analytics",
    }


def test_analytics_summary_counts_completion_and_overdue_tasks() -> None:
    response = client.post(
        "/analytics/summary",
        json={
            "organization_id": "org-1",
            "projects": [
                {
                    "status": "ACTIVE",
                    "tasks": [
                        {"status": "DONE", "due_date": "2000-01-01"},
                        {"status": "IN_PROGRESS", "due_date": "2000-01-01"},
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
        "overdue_task_count": 1,
        "task_completion_rate": 50.0,
    }


def test_analytics_summary_rejects_unknown_fields() -> None:
    response = client.post(
        "/analytics/summary",
        json={"organization_id": "org-1", "projects": [], "unexpected": True},
    )

    assert response.status_code == 422
