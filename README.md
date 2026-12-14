# WorkSphere

For assessment submission, see the [completion tracker](docs/ASSESSMENT_COMPLETION_TRACKER.md), [architecture and ER diagrams](docs/architecture.md), [API and Postman guide](docs/api.md), [local test and incident evidence](docs/assessment-verification.md), and [production approval checklist](docs/PRODUCTION_APPROVAL_CHECKLIST.md).

The [real-time and queue guide](docs/realtime-and-queues.md) describes live workspace invalidations, background analytics and recovery behavior.

Team members can download an iCalendar snapshot from **My task due dates** and import it into a compatible calendar. The file contains their assigned task titles and deadlines. Download a fresh snapshot for later changes. The app does not send calendar data to a provider.

WorkSphere is a multi-tenant project and workflow management platform. This repository is a TypeScript/npm monorepo with a Next.js web app, an Express API, a shared PostgreSQL/Prisma schema, and a separate FastAPI analytics service.

## Requirements

- Node.js 22.13+ (use the latest Node 22 patch for local development and tests)
- npm 10+
- Docker Desktop (for PostgreSQL and Redis)
- Python 3.11+ (for the analytics service)

## Local setup

1. Copy `.env.example` to `.env`. Set a unique `JWT_SECRET` and a separate `ANALYTICS_SERVICE_SECRET`. The analytics credential must be 32–128 URL-safe characters (letters, digits, underscores, or hyphens).
2. Install Node dependencies with `npm install`.
3. Start local infrastructure with `docker compose up -d postgres redis`.
4. Generate the Prisma client with `npm run db:generate`.
5. Apply the database schema with `npm run db:migrate`.
6. Run the web app and API with `npm run dev`.
7. In a separate terminal, start background notifications/workflows with `npm run dev:worker`.

Alternatively, run the full stack with `docker compose up --build -d --wait`. For a new disposable Compose database, apply the checked-in migrations with `docker compose exec api npm run db:deploy`. The network listener and database probe can pass before the schema is installed. Compose exposes development ports on loopback and separates the web, database/Redis, and analytics networks. Application images run as non-root users. Check ownership of any pre-existing local upload volume before reusing it with the non-root API and worker.

## Temporary Render demo

The root `render.yaml` Blueprint provisions a free Render demo in Singapore. After pushing the repository to GitHub, create a Blueprint in Render and select this repository. The API and queue worker share one free web service; database migrations run with `prisma migrate deploy` during startup.

This is for preview/testing only, not production: free web services sleep when idle, free Postgres expires after 30 days, Redis data is non-persistent, and uploaded files are stored on an ephemeral filesystem. Background jobs pause while the API service sleeps. Free services share the workspace's monthly instance-hour allowance; bandwidth or build usage beyond included amounts can incur charges if a payment method is enabled, so set a spending limit in Render before deployment. Do not store important or personal data in this demo.

For invitation email delivery, set `RESEND_API_KEY` as a secret and configure `EMAIL_FROM` with a sender address on a verified Resend domain. The local `.env.example` includes an empty `RESEND_API_KEY` placeholder; set a real key only in your ignored `.env` file or hosting-provider secret settings. To persist uploads outside Render's ephemeral filesystem, provision an S3 bucket first, then set `STORAGE_DRIVER=s3`, `AWS_REGION`, `S3_BUCKET`, `S3_PREFIX`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY` on the API service. The API service also runs the worker, so both processes share these settings. Do not enable S3 mode before the bucket and credentials are configured. S3 may incur charges and is not guaranteed to be free; the free Render demo does not include durable database backups.

The web app is served at `http://localhost:3000`; the API health check is at `http://localhost:4000/api/v1/health`. OpenAPI JSON is at `http://localhost:4000/api/v1/openapi.json`.

The FastAPI analytics service accepts validated project/task snapshots at `POST /analytics/summary` and does not persist records. Express verifies organization membership and sends a tenant-scoped snapshot with a service bearer credential. The FastAPI `/health` endpoint remains available without credentials.

Before a Render rollout, set the same `ANALYTICS_SERVICE_SECRET` in the Environment settings for both `priyanshudangi-worksphere-1-api` and `priyanshudangi-worksphere-1-analytics`. Supply the value through Render's secret settings. Keep `ANALYTICS_API_URL` pointed at the analytics HTTPS URL. For existing Blueprints, add the secret to both services manually.

## Analytics service

From `services/analytics`, create and activate a Python virtual environment and install `requirements.txt`. Provide the same `ANALYTICS_SERVICE_SECRET` from the root `.env` to the Python process through its environment, then run `uvicorn app.main:app --reload --port 8000`. The health endpoint is `http://localhost:8000/health`. Docker Compose supplies the shared credential to both processes from the root `.env`.

### Offline task-activity reports

Use Python 3.11+ to process a UTF-8 CSV export from a single organization. The package runs offline and has no runtime dependencies outside the Python standard library. FastAPI shares its task status, overdue and completion rules. The existing analytics endpoint continues to process bounded JSON requests.

```sh
cd services/analytics
python -m task_activity examples/task_activity.csv --organization-id org-demo --as-of 2026-12-11 --skip-invalid --output activity-report
python -m benchmarks.benchmark_task_activity --tasks 10000
python -m benchmarks.benchmark_task_activity --tasks 100000
python -m benchmarks.benchmark_task_activity --tasks 500000
python -m pytest
```

Install the standalone CLI with `python -m pip install ./services/analytics` from the repository root. The installed command is `worksphere-task-activity`. Python callers can import `process_export` from `task_activity` and pass an open text stream.

The CSV requires the header `organization_id,task_id,assignee_id,status,created_at,updated_at,due_date,completed_at` in any order. Each physical line represents one task snapshot after an activity. Existing status values are `TODO`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`, and `BLOCKED`. The three timestamps use ISO 8601 with a timezone. The processor converts them to UTC. `assignee_id`, `due_date` and `completed_at` may be blank. Due dates use `YYYY-MM-DD`. If present, `completed_at` must belong to a `DONE` snapshot and fall between creation and update. IDs are 1–128 characters and use letters, numbers, underscores or hyphens, starting with a letter or number. An input line is limited to 4,096 characters.

The report uses the latest snapshot per task through the end of the selected UTC date. An open task is overdue when its due date is earlier than that date. Completion rate is the percentage of tasks currently `DONE`. Average cycle time uses completed tasks with a known completion timestamp. On-time rate uses completed tasks with both completion timestamps and due dates. Reports include overall totals, per-assignee metrics with an unassigned group, overdue task details and rejected line numbers. See [sample input](services/analytics/examples/task_activity.csv) and [expected CSV and JSON reports](services/analytics/examples/expected).

Rows are read incrementally, and a temporary SQLite database tracks snapshots on disk. It supports out-of-order exports without holding task IDs or assignees in memory. Identical snapshots at the same timestamp count as duplicates. Conflicting snapshots at that timestamp fail by default. With `--skip-invalid`, the first accepted snapshot is retained and the conflicting row is logged in `rejected.csv`. Mixed organization IDs always fail. Partial reports stay in temporary storage and are published only after the run completes. Choose a new output directory on a restricted volume and allow disk space for snapshots, reports and SQLite sorting. The benchmark generates two snapshots and a distinct assignee per task, checks the calculated totals, and records process peak memory and throughput.

On the local Windows Python 3.11 run, 20,000 rows took 0.40 s and used 22.77 MiB peak process memory. The 200,000-row run took 3.75 s and used 24.84 MiB. The 1,000,000-row run took 18.94 s and used 24.82 MiB. All three runs matched the expected totals. These timings cover processing and report writing after input generation.

## Current scope

The API includes registration, login, session refresh, logout, and current-user endpoints, plus tenant-scoped organization/team/project/task/invitation/audit/workflow/analytics endpoints and notification listing/read state. The dashboard reads live projects, tasks, milestones, task comments and attachments, team membership, analytics, notifications, audit activity, invitations, and worker/outbox counts. Organization selection follows the authenticated user's memberships. Only organization owners can access the member directory and manage team membership.

Authentication uses 15-minute access JWTs and rotating refresh cookies with a 14-day absolute session lifetime. Logout or refresh-token reuse revokes that session. Other sessions stay active. Deploy behind HTTPS with `WEB_ORIGIN` set to the browser-facing Next.js origin. The session migration adds tables and preserves existing accounts and passwords. Existing users sign in once after rollout to receive session-bound credentials.

Domain events are written to a PostgreSQL outbox and dispatched by the worker to Redis-backed jobs, with retry state and platform-admin visibility. Audited business mutations and their audit/outbox records are committed in the same PostgreSQL transaction.

Invitations are delivered through the Resend API when `RESEND_API_KEY` is configured. Without the key, the API reports that delivery is not configured and returns the one-time token to the organization owner.

Task attachments use the local filesystem by default (`STORAGE_DRIVER=local`, `STORAGE_DIR` defaults to `apps/api/uploads`); Compose mounts the same persistent volume into the API and worker. To use AWS S3, set `STORAGE_DRIVER=s3`, `AWS_REGION`, `S3_BUCKET`, and optionally `S3_PREFIX` (defaults to `worksphere`). Configure AWS credentials through the hosting provider's secret environment settings or an attached IAM role. The API and worker must use the same storage settings. S3 costs are separate from Render's free tier and depend on account eligibility, region, storage, and requests. Uploads are limited to 10 MB and supported content types. Removing attachment metadata deletes its object; a daily worker sweep also removes orphaned objects left behind by cascading task/project/organization deletion or interrupted cleanup.

The worker and API require the same configured database and Redis. Container startup includes the worker service. For local development, start it separately with `npm run dev:worker`.

The local Compose stack, migrations, service health endpoints, and automated checks have been verified. Full live authentication/business-flow tests, production SMTP and S3 credentials, and durable database/file backups still require provider setup and have not been verified. This demo is not production-ready.

## Checks

Run `npm run lint`, `npm run test`, `npm run build`, and `npm audit`. The analytics service tests run with `python -m pytest` from `services/analytics`. CI runs the Node and Python checks on GitHub Actions.

To include the auth lifecycle integration suite in `npm run test`, set `AUTH_LIFECYCLE_TEST_DATABASE_URL` to a migrated, disposable localhost PostgreSQL database named `worksphere_auth_test` or `worksphere_task_test`. The suite writes test users and sessions.

## PostgreSQL backup and disaster recovery

Use `scripts/postgres/backup.py` for encrypted database backups and `scripts/postgres/verify_restore.py` for restores into a new disposable localhost database. The verifier compares row counts and complete-row fingerprints for organizations, users, tasks, audit logs, sessions, and other core tables against the source snapshot. Store backups off-site and verify a downloaded copy before a schema rollout. The Render Free database and local Compose volume alone provide no recovery copy.

The [PostgreSQL recovery runbook](docs/postgresql-recovery.md) covers backup scheduling, key handling, off-site retention, restore commands, pending Prisma migration order, and incident recovery.
