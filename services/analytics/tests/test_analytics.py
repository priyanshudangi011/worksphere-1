from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.main import AnalyticsInput, app, summarize

client = TestClient(app)


def test_analytics_summary_counts_projects_and_tasks(service_headers: dict[str, str]) -> None:
    response = client.post(
        "/analytics/summary",
        headers=service_headers,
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
        "completed_with_cycle_time": 0,
        "average_cycle_time_hours": None,
        "workload_by_assignee": [{
            "assignee_id": None, "task_count": 2, "open_task_count": 1,
            "completed_task_count": 1, "overdue_task_count": 0,
            "completed_with_cycle_time": 0, "average_cycle_time_hours": None,
        }],
    }


def test_workload_and_cycle_time_across_projects() -> None:
    created = "2026-01-01T00:00:00Z"
    payload = AnalyticsInput.model_validate({
        "organization_id": "org-1",
        "projects": [
            {"status": "ACTIVE", "tasks": [
                {"status": "DONE", "assignee_id": "a", "created_at": created,
                 "completed_at": "2026-01-01T05:00:00+01:00"},
                {"status": "DONE", "assignee_id": "a", "created_at": created},
                {"status": "BLOCKED", "due_date": "2026-01-01"},
            ]},
            {"status": "ACTIVE", "tasks": [
                {"status": "DONE", "assignee_id": "b", "created_at": created,
                 "completed_at": "2026-01-01T00:00:00Z"},
                {"status": "TODO", "assignee_id": "a", "due_date": "2026-01-02"},
            ]},
        ],
    })
    result = summarize(payload, date(2026, 1, 2))
    assert (result.completed_with_cycle_time, result.average_cycle_time_hours) == (2, 2.0)
    a, b, unassigned = result.workload_by_assignee
    assert (a.assignee_id, a.task_count, a.open_task_count, a.average_cycle_time_hours) == ("a", 3, 1, 4.0)
    assert (b.assignee_id, b.average_cycle_time_hours) == ("b", 0.0)
    assert (unassigned.assignee_id, unassigned.overdue_task_count) == (None, 1)


def test_authenticated_empty_summary(service_headers: dict[str, str]) -> None:
    response = client.post("/analytics/summary", headers=service_headers,
                           json={"organization_id": "org-1", "projects": []})
    assert response.status_code == 200
    assert response.json()["workload_by_assignee"] == []
    assert response.json()["completed_with_cycle_time"] == 0
    assert response.json()["average_cycle_time_hours"] is None


@pytest.mark.parametrize("changes", [
    {"assignee_id": "   "},
    {"created_at": "2026-01-02T00:00:00"},
    {"created_at": None},
    {"completed_at": "2026-01-01T00:00:00Z"},
    {"status": "IN_PROGRESS"},
])
def test_rejects_invalid_workload_or_timing(service_headers: dict[str, str], changes: dict) -> None:
    task = {
        "status": "DONE", "assignee_id": "a",
        "created_at": "2026-01-02T00:00:00Z", "completed_at": "2026-01-03T00:00:00Z",
        **changes,
    }
    response = client.post("/analytics/summary", headers=service_headers, json={
        "organization_id": "org-1", "projects": [{"status": "ACTIVE", "tasks": [task]}],
    })
    assert response.status_code == 422


def test_analytics_rejects_unexpected_fields(service_headers: dict[str, str]) -> None:
    response = client.post(
        "/analytics/summary",
        headers=service_headers,
        json={"organization_id": "org-1", "projects": [], "admin": True},
    )

    assert response.status_code == 422


@pytest.mark.parametrize(
    "authorization",
    [[], [("Authorization", "Bearer " + "y" * 32)], [("Authorization", "Basic " + "x" * 32)],
     [("Authorization", "Bearer " + "x" * 32)] * 2],
    ids=["missing", "wrong-token", "wrong-scheme", "duplicate"],
)
def test_rejects_untrusted_service_credentials(
    service_headers: dict[str, str], authorization: list[tuple[str, str]]
) -> None:
    response = client.post(
        "/analytics/summary",
        headers=authorization,
        json={"organization_id": "org-1", "projects": []},
    )

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert response.json() == {"detail": "Service authentication required."}
    assert service_headers["Authorization"].removeprefix("Bearer ") not in response.text


@pytest.mark.parametrize("configured_secret", [None, "invalid"])
def test_fails_closed_without_a_valid_service_configuration(
    monkeypatch: pytest.MonkeyPatch, configured_secret: str | None
) -> None:
    if configured_secret is None:
        monkeypatch.delenv("ANALYTICS_SERVICE_SECRET", raising=False)
    else:
        monkeypatch.setenv("ANALYTICS_SERVICE_SECRET", configured_secret)

    response = client.post("/analytics/summary", json={"organization_id": "org-1", "projects": []})

    assert response.status_code == 503
    assert response.json() == {"detail": "Analytics service is unavailable."}
