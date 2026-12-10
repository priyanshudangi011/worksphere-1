# WorkSphere

WorkSphere is a multi-tenant project and workflow management platform. This repository is a TypeScript/npm monorepo with a Next.js web app, an Express API, a shared PostgreSQL/Prisma schema, and a separate FastAPI analytics service.

## Requirements

- Node.js 22+
- npm 10+
- Docker Desktop (for PostgreSQL and Redis)
- Python 3.11+ (for the analytics service)

## Local setup

1. Copy `.env.example` to `.env` and set a unique `JWT_SECRET` (at least 32 characters). PowerShell: `Copy-Item .env.example .env`.
2. Install Node dependencies with `npm install`.
3. Start local infrastructure with `docker compose up -d postgres redis`.
4. Generate the Prisma client with `npm run db:generate`.
5. Apply the database schema with `npm run db:migrate`.
6. Run the web app and API with `npm run dev`.
7. In a separate terminal, start background notifications/workflows with `npm run dev:worker`.

Alternatively, run the full stack in containers with `docker compose up --build -d` instead of starting local web/API processes. The Compose stack includes PostgreSQL, Redis, the API, worker, web app, and analytics service. Apply the checked-in initial schema migration from the root with `npm run db:migrate`.

## Temporary Render demo

The root `render.yaml` Blueprint provisions a free Render demo in Singapore. After pushing the repository to GitHub, create a Blueprint in Render and select this repository. The API and queue worker share one free web service; database migrations run with `prisma migrate deploy` during startup.

This is for preview/testing only, not production: free web services sleep when idle, free Postgres expires after 30 days, Redis data is non-persistent, and uploaded files are stored on an ephemeral filesystem. Background jobs pause while the API service sleeps. Free services share the workspace's monthly instance-hour allowance; bandwidth or build usage beyond included amounts can incur charges if a payment method is enabled, so set a spending limit in Render before deployment. Do not store important or personal data in this demo.

For invitation email delivery, set `RESEND_API_KEY` as a secret and configure `EMAIL_FROM` with a sender address on a verified Resend domain. The local `.env.example` includes an empty `RESEND_API_KEY` placeholder; set a real key only in your ignored `.env` file or hosting-provider secret settings. To persist uploads outside Render's ephemeral filesystem, provision an S3 bucket first, then set `STORAGE_DRIVER=s3`, `AWS_REGION`, `S3_BUCKET`, `S3_PREFIX`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY` on the API service. The API service also runs the worker, so both processes share these settings. Do not enable S3 mode before the bucket and credentials are configured. S3 may incur charges and is not guaranteed to be free; the free Render demo does not include durable database backups.

The web app is served at `http://localhost:3000`; the API health check is at `http://localhost:4000/api/v1/health`. OpenAPI JSON is at `http://localhost:4000/api/v1/openapi.json`.

The FastAPI analytics service accepts validated project/task snapshots at `POST /analytics/summary` and does not persist records. The authenticated Express endpoint `/api/v1/organizations/{organizationId}/analytics/summary` verifies organization membership and supplies a tenant-scoped database snapshot.

## Analytics service

From `services/analytics`, create and activate a Python virtual environment, install `requirements.txt`, then run `uvicorn app.main:app --reload --port 8000`. Health check: `http://localhost:8000/health`.

## Current scope

The API includes registration/login/current-user endpoints with an HttpOnly session cookie, tenant-scoped organization/team/project/task/invitation/audit/workflow/analytics endpoints, and notification listing/read state. The dashboard reads live projects, tasks, milestones, task comments and attachments, team membership, analytics, notifications, audit activity, invitations, and worker/outbox counts. Organization selection follows the authenticated user's memberships; only organization owners can access the member directory and manage team membership.

Domain events are written to a PostgreSQL outbox and dispatched by the worker to Redis-backed jobs, with retry state and platform-admin visibility. Audited business mutations and their audit/outbox records are committed in the same PostgreSQL transaction.

Invitations are delivered through the Resend API when `RESEND_API_KEY` is configured. Without the key, the API reports that delivery is not configured and returns the one-time token to the organization owner.

Task attachments use the local filesystem by default (`STORAGE_DRIVER=local`, `STORAGE_DIR` defaults to `apps/api/uploads`); Compose mounts the same persistent volume into the API and worker. To use AWS S3, set `STORAGE_DRIVER=s3`, `AWS_REGION`, `S3_BUCKET`, and optionally `S3_PREFIX` (defaults to `worksphere`). Configure AWS credentials through the hosting provider's secret environment settings or an attached IAM role. The API and worker must use the same storage settings. S3 costs are separate from Render's free tier and depend on account eligibility, region, storage, and requests. Uploads are limited to 10 MB and supported content types. Removing attachment metadata deletes its object; a daily worker sweep also removes orphaned objects left behind by cascading task/project/organization deletion or interrupted cleanup.

The worker and API require the same configured database and Redis. Container startup includes the worker service. For local development, start it separately with `npm run dev:worker`.

The local Compose stack, migrations, service health endpoints, and automated checks have been verified. Full live authentication/business-flow tests, production SMTP and S3 credentials, and durable database/file backups still require provider setup and have not been verified. This demo is not production-ready.

## Checks

Run `npm run lint`, `npm run test`, `npm run build`, and `npm audit`. The analytics service tests run with `python -m pytest` from `services/analytics`. CI runs the Node and Python checks on GitHub Actions.
