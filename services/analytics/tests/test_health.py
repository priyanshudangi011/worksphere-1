import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_returns_service_status(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ANALYTICS_SERVICE_SECRET", raising=False)
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "worksphere-analytics",
    }


def test_ready_returns_200_without_a_request_credential(service_headers: dict[str, str]) -> None:
    response = client.get("/ready")

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {"status": "ready", "service": "worksphere-analytics"}
    assert service_headers["Authorization"].removeprefix("Bearer ") not in response.text


@pytest.mark.parametrize("secret", [None, "", "too-short", "x" * 129, "x" * 32 + "\n"])
def test_ready_returns_generic_503_when_configuration_is_invalid(
    monkeypatch: pytest.MonkeyPatch, secret: str | None
) -> None:
    if secret is None:
        monkeypatch.delenv("ANALYTICS_SERVICE_SECRET", raising=False)
    else:
        monkeypatch.setenv("ANALYTICS_SERVICE_SECRET", secret)

    response = client.get("/ready")

    assert response.status_code == 503
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {"status": "unavailable", "service": "worksphere-analytics"}
    assert client.get("/health").status_code == 200


def test_analytics_summary_counts_completion_and_overdue_tasks(service_headers: dict[str, str]) -> None:
    response = client.post(
        "/analytics/summary",
        headers=service_headers,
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
        "completed_with_cycle_time": 0,
        "average_cycle_time_hours": None,
        "workload_by_assignee": [{
            "assignee_id": None, "task_count": 2, "open_task_count": 1,
            "completed_task_count": 1, "overdue_task_count": 1,
            "completed_with_cycle_time": 0, "average_cycle_time_hours": None,
        }],
    }


def test_analytics_summary_rejects_unknown_fields(service_headers: dict[str, str]) -> None:
    response = client.post(
        "/analytics/summary",
        headers=service_headers,
        json={"organization_id": "org-1", "projects": [], "unexpected": True},
    )

    assert response.status_code == 422
