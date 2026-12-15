# WorkSphere task activity processor

The standalone package processes a WorkSphere CSV export for one organization and writes overall, per-assignee, overdue and rejected-row reports. It requires Python 3.11+ and has no third-party runtime dependencies.

```sh
worksphere-task-activity input.csv --organization-id org-demo --as-of 2026-12-11 --output report
```

The input header is `organization_id,task_id,assignee_id,status,created_at,updated_at,due_date,completed_at`. Supply a UTF-8 file with one snapshot per line and timezone-aware timestamps. Reports use the latest snapshot for each task through the end of the selected UTC date. The output path must be a new directory.

From Python, use `task_activity.process_export(source, output, organization_id=..., as_of=...)` with an open text stream, an output path, and a `datetime.date`. The WorkSphere repository README describes the export contract, sample reports and benchmark commands.
## Live analytics API

`POST /analytics/summary` accepts an organization snapshot from Express with the configured service bearer credential. Express sends only projects and tasks the caller can access. FastAPI exposes the request and response models at `/docs` and `/openapi.json`.

The workspace dashboard displays the summary in **Delivery analytics**. Workload names come from authorized workspace data, with assignee IDs shown when names are unavailable. Use **Refresh analytics** to request a current snapshot after task changes. A failed analytics request does not block the rest of the dashboard.

`GET /health` reports process liveness. `GET /ready` returns `200` when the required `ANALYTICS_SERVICE_SECRET` is configured with the expected format, or a generic `503` otherwise. Both probes are available without a bearer token. Readiness checks configuration locally with a 128-character validation bound. FastAPI has no database, Redis, or upstream HTTP dependency. To verify that Express and FastAPI have matching credentials, run the authenticated summary flow. No production probe settings are changed by this implementation.

Each workload row groups tasks by their current assignee ID. A null ID groups unassigned tasks. The row includes total, open, completed, and overdue counts. Empty organizations return an empty workload array. An open task is overdue only after its due date in UTC.

Cycle time is elapsed hours from task creation to its latest audited transition into `DONE`, using the same definition as the offline report. Only currently completed tasks with trustworthy completion evidence enter the average. Older tasks and tasks created directly as completed may lack a recorded transition. They still count as completed. The response exposes the sample size as `completed_with_cycle_time` and returns a null average when the sample is empty.

For example, an active project with one unassigned task completed two hours after creation sends the following snapshot to FastAPI.

```json
{"organization_id":"example-org","projects":[{"status":"ACTIVE","tasks":[{"status":"DONE","assignee_id":null,"created_at":"2026-01-01T09:00:00Z","completed_at":"2026-01-01T11:00:00Z"}]}]}
```

The response is:

```json
{
  "project_count": 1,
  "active_project_count": 1,
  "task_count": 1,
  "completed_task_count": 1,
  "overdue_task_count": 0,
  "task_completion_rate": 100.0,
  "completed_with_cycle_time": 1,
  "average_cycle_time_hours": 2.0,
  "workload_by_assignee": [
    {
      "assignee_id": null,
      "task_count": 1,
      "open_task_count": 0,
      "completed_task_count": 1,
      "overdue_task_count": 0,
      "completed_with_cycle_time": 1,
      "average_cycle_time_hours": 2.0
    }
  ]
}
```

The calculation test covers a multi-project snapshot and verifies expected averages, a zero-hour completion, overdue work, and exclusion of missing timestamps.

To run the optional Express-to-FastAPI integration test, start FastAPI bound to `127.0.0.1` with `ANALYTICS_SERVICE_SECRET=worksphere-local-analytics-test-secret` in a local test process. Set `ANALYTICS_INTEGRATION_TEST_URL` to that loopback origin and `TASK_CONCURRENCY_TEST_DATABASE_URL` to a migrated disposable localhost `worksphere_task_test` database before running the API suite.
