# Live updates and background queues

The assessment requires live task and project updates, background notifications, reminders and analytics, plus retries, idempotency, failed-job handling and worker recovery. It names Redis and BullMQ for queues and leaves the live transport open.

## Workspace updates

The browser opens an authenticated SSE stream at `GET /api/v1/organizations/{organizationId}/events` through the existing same-origin API proxy. The server sends only project/task refresh flags. It checks the token, live session and current organization membership on every poll. Team members are scoped to their project memberships and tasks assigned to or created by them. An unrelated tenant cannot subscribe.

Every three seconds PostgreSQL computes a compact fingerprint of the current visible projects and tasks. Task versions and project update timestamps detect edits. IDs detect creation, deletion and visibility changes. Identical fingerprints produce only a heartbeat. No business records or provider secrets travel through the stream. The UI reloads authorized REST resources, ignores duplicate SSE IDs within a connection and checks its session before reconnecting with bounded backoff. Closing the view aborts the subscription. A fresh connection requests an authoritative snapshot to cover missed updates.

Each stream has a 60-second lease, with process limits of 128 streams and six per user. This is a small-workspace design. Loads with many concurrent viewers or very large workspaces need measured query budgets before rollout. The stream is independent of Redis, and therefore shares PostgreSQL availability with the REST API.

## Queued analytics

**Refresh in background** submits to `POST /api/v1/organizations/{organizationId}/analytics/summary/jobs`, then polls `GET /api/v1/organizations/{organizationId}/analytics/summary/jobs/{jobId}`. The existing direct refresh stays available. Requests are coalesced by tenant, requester, role and a 15-second window. The worker rechecks membership and calls the existing tenant-scoped summary service. It retries transient failures with exponential backoff. Authorization and unsupported input are terminal failures. Failed jobs remain available for internal inspection under capped BullMQ retention. The API exposes only a generic state. Retry via a fresh request after resolving the underlying condition.

Job status requires the same tenant, user and role. A completed team-member result is withheld if the visible project/task fingerprint has changed. Completed results can be read for five minutes. BullMQ prunes completed and failed records on subsequent jobs based on age and count. Redis job data contains internal identities and results, so Redis must stay private. Analytics jobs are read-only and can be resubmitted after Redis data loss. The PostgreSQL outbox remains the durable source for notification and workflow processing.

## Local demonstration

Start the disposable Compose stack and apply the checked-in migrations to its local database. Both the API and the separate Compose worker receive `ANALYTICS_API_URL` and `ANALYTICS_SERVICE_SECRET`, and both can reach FastAPI through the analytics network. Use two tabs in the same test account. Create or change a task in one tab and observe the other tab update without a reload. Use **Refresh in background** and confirm the summary completes. The [verification report](assessment-verification.md) lists local tests and incident evidence.
