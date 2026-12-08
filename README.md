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

Alternatively, run the full stack in containers with `docker compose up --build -d` instead of starting local web/API processes. The Compose stack includes PostgreSQL, Redis, Mailpit, the API, worker, web app, and analytics service. Apply the checked-in initial schema migration from the root with `npm run db:migrate`.

The web app is served at `http://localhost:3000`; the API health check is at `http://localhost:4000/api/v1/health`. OpenAPI JSON is at `http://localhost:4000/api/v1/openapi.json`.

The FastAPI analytics service accepts validated project/task snapshots at `POST /analytics/summary` and does not persist records. The authenticated Express endpoint `/api/v1/organizations/{organizationId}/analytics/summary` verifies organization membership and supplies a tenant-scoped database snapshot.

## Analytics service

From `services/analytics`, create and activate a Python virtual environment, install `requirements.txt`, then run `uvicorn app.main:app --reload --port 8000`. Health check: `http://localhost:8000/health`.

## Current scope

The API includes registration/login/current-user endpoints with an HttpOnly session cookie, tenant-scoped organization/team/project/task/invitation/audit/workflow/analytics endpoints, and notification listing/read state. The dashboard reads live projects, tasks, milestones, task comments and attachments, team membership, analytics, notifications, audit activity, invitations, and worker/outbox counts. Organization selection follows the authenticated user's memberships; only organization owners can access the member directory and manage team membership.

Domain events are written to a PostgreSQL outbox and dispatched by the worker to Redis-backed jobs, with retry state and platform-admin visibility. Audited business mutations and their audit/outbox records are committed in the same PostgreSQL transaction.

Invitations are delivered by SMTP when `SMTP_URL` is configured. Compose uses Mailpit (`http://localhost:8025`) for local email inspection. Without SMTP, the API reports that delivery is not configured and returns the one-time token to the organization owner.

Task attachments are stored on the local filesystem under `STORAGE_DIR` (default `apps/api/uploads`); Compose mounts the same persistent volume into the API and worker. Uploads are limited to 10 MB and supported content types. Removing attachment metadata deletes its file; a daily worker sweep also removes orphaned files left behind by cascading task/project/organization deletion or interrupted cleanup.

The worker and API require the same configured database and Redis. Container startup includes the worker service. For local development, start it separately with `npm run dev:worker`.

Database migrations and service-to-service flows must be verified against a running PostgreSQL, Redis, SMTP, and Python analytics runtime before deployment. This project has not been verified as production-ready because those live infrastructure checks are still outstanding.

## Checks

Run `npm run lint`, `npm run test`, `npm run build`, and `npm audit`. The analytics service tests run with `python -m pytest` from `services/analytics`. CI runs the Node and Python checks on GitHub Actions.
