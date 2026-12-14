# WorkSphere API

The Express API is versioned under `/api/v1`. Open `GET /api/v1/openapi.json` for its machine-readable contract. FastAPI publishes `/docs` and `/openapi.json`. Import the [local Postman collection](worksphere.postman_collection.json) for the authenticated smoke sequence.

Run the full collection with a disposable localhost stack. **Register** generates a synthetic account. The collection creates an organization, project, and task and saves their IDs in runtime variables. Postman stores session cookies for the API origin. **Refresh session** rotates the refresh cookie, and **Logout** revokes the session. The UI normally reaches Express through Next.js’s same-origin rewrite. The protected FastAPI summary uses a service credential and accepts a snapshot from Express.

```sh
npm exec --yes --package=newman@6.2.1 -- newman run docs/worksphere.postman_collection.json --bail
```

Use `--env-var api=http://localhost:53000/api/v1 --env-var analytics=http://127.0.0.1:58000` if the disposable stack uses those ports. Keep the fixture passwords and session cookies out of exported reports.

Typical error responses use `{"error":{"message":"..."}}`. A malformed body returns `400`, an invalid session returns `401`, and a resource outside the caller’s permitted scope may return `404`. Stale task versions return `409`. Use the `X-Request-Id` response header when reporting an unexpected API error. The API logs the correlation ID, HTTP method and status without dumping the exception.

Task listing accepts `page`, `pageSize`, `status`, `priority`, `assigneeId` and `search`. Task edits use the current integer `version`. Reload the resource and reconcile the edit after a conflict. The collection exercises the stale version and revoked session responses as well as the organization analytics proxy and service probes.

Invitation resend has a 60-second cooldown. The workspace event stream returns `429` when its live-connection limit is reached. The current API has no global rate-limit contract and no inbound provider webhook routes. The calendar flow exports iCalendar files and does not require a webhook endpoint.

## Project and task discovery

Project lists keep their existing response when requested without query parameters. Supply `page`, `pageSize`, `search`, `status` or `sort` to use the paginated response. Project sort options are `recent`, `name` and `due`. Tasks also accept `sort` with `due`, `recent`, `title` and `priority`. Use `unassigned=true` in place of `assigneeId` to find unassigned tasks. Paginated responses include `pagination.hasNext`.

Task editors can browse `GET /projects/:projectId/tasks/:taskId/parent-candidates` relative to their organization API path. It supports title search and paging and excludes the task and its descendants. The versioned write still checks hierarchy integrity when the parent is saved.

Removing project membership revokes project access. The operation retains task assignments and historical audit records. The worker rechecks current task visibility before creating task notifications, including reminders and queued notices. Authorized managers can reassign affected tasks as a separate versioned action.

## Owner dashboard reporting

`GET /analytics/project-progress?projectIds=...` accepts up to ten comma-separated project IDs and returns counts by project and task status. `GET /analytics/task-trends?days=7` supports 7, 30 and 90 UTC days and returns daily counts for recorded task creations and transitions into `DONE`. Older audit rows without a before/after status do not establish a completion transition.
