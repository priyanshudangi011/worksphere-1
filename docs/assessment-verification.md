# Local assessment verification

## Isolated staging rehearsal

Use the secondary Compose file with a separate project and synthetic configuration. PostgreSQL, Redis, and Express have no published host ports in this profile. Web and FastAPI probes are loopback only.

```sh
docker compose -p worksphere-assessment-staging -f docker-compose.yml -f docker-compose.staging.yml config --quiet
docker compose -p worksphere-assessment-staging -f docker-compose.yml -f docker-compose.staging.yml up -d --build --wait
docker compose -p worksphere-assessment-staging -f docker-compose.yml -f docker-compose.staging.yml exec -T api npm run db:deploy
npm exec --yes --package=newman@6.2.1 -- newman run docs/worksphere.postman_collection.json --env-var api=http://localhost:53100/api/v1 --env-var analytics=http://127.0.0.1:58100 --bail
docker compose -p worksphere-assessment-staging -f docker-compose.yml -f docker-compose.staging.yml stop
```

Supply synthetic `JWT_SECRET` and `ANALYTICS_SERVICE_SECRET` in the process environment. Load the Playwright platform administrator fixture only in this disposable database. This profile rehearses the container boundaries locally. Render networking, managed databases, and external providers require separate verification.

The rehearsal built the API, web, analytics, and worker and applied all four checked-in migrations to fresh staging volumes. Playwright passed all 15 journeys. Newman passed 19 requests and 25 assertions, including validation against the served OpenAPI schemas for liveness, readiness, and analytics. The staging and candidate frontend copies matched all 48 local source files after line-ending normalization.

The initial post-browser API shutdown returned exit code 137. The API now drains HTTP traffic, disconnects Prisma and closes its queue clients under a deadline. The restart rehearsal recorded exit code 0 for both Node services and preserved 17 synthetic organizations, the Redis marker, and attachment fixture bytes. Separately, the web image was pushed to and pulled from a disposable loopback registry under the same manifest digest.

The [draft PR](https://github.com/priyanshudangi011/worksphere-1/pull/2) and [release issue](https://github.com/priyanshudangi011/worksphere-1/issues/1) record collaboration evidence. Render remains blocked on verified production recovery and credential cutover evidence.

## December 14, 2026 evidence

The checks used synthetic accounts, loopback endpoints, and disposable Docker volumes. The existing four Prisma migrations applied cleanly to a fresh test database. Assessment 14 and production systems were outside this run.

| Check | Observed result |
|---|---|
| Node API integration | 147 passed across 23 files with PostgreSQL, Redis and FastAPI enabled. The concurrency suite used two authorized actors and verified one `200`, one `409`, a complete before/after audit entry, and exactly one matching outbox event. Other tests verified transaction rollback and notification replay deduplication. |
| Web and browser | Web lint and TypeScript passed. 37 component/unit tests and 15 Playwright journeys passed on the disposable stack, including all five roles, tenant switching, invitation acceptance, task assignment, and version reconciliation. |
| Python | 47 passed. Starlette emitted one TestClient deprecation warning. The earlier one-million-row benchmark is recorded below. |
| OpenAPI | `openapi-spec-validator==0.7.2` accepted the live localhost Express (53 path templates) and FastAPI (3 path templates) OpenAPI 3.1.0 documents. Source inventory matched all 72 Express application operations to the spec. The remaining route is the document endpoint itself. Newman exercises the documented smoke paths. |
| Postman | Newman 6.2.1 passed 18 requests and 20 assertions, including cookie rotation, fixture creation, pagination, stale version, analytics, logout, and signed-out denial. See the [reproduction command](api.md). |
| Calendar | Ran the frontend exporter with a duplicate task and another person's task. Python `icalendar==6.3.2` read back one event and verified the UID, escaped Unicode summary, and UTC timestamp. This provides local file interoperability evidence. Hosted calendar import and real provider calls were outside this run. |
| Provider transport | After the API build, `node scripts/verify-local-provider-contracts.mjs` used the actual Resend and AWS SDK clients against an HTTP fixture bound to loopback. It verified email request and failure redaction, signed conditional object writes, same-content retry, conflict for a different body, byte round trip, and deletion. Provider accounts and inbound webhooks were outside this test. |
| Dependency scan | The npm audit initially reported one high-severity advisory in the web copy of Zod. A scoped update to 4.6.6 cleared the report. |
| Containers | All four application images built and all six services started. Runtime UIDs were API 1000, worker 1000, web 1000, analytics 10001. Compose now starts the two Node processes directly and persists Redis with AOF. API and worker each exited with code 0 on Docker stop. A stop/start retained 167 synthetic organizations, the Redis marker, and the attachment fixture bytes. |
| Hosted CI baseline | A read-only GitHub Actions check found a successful push-triggered CI run for committed baseline `a0e50d9`. The current uncommitted tree and its additional Newman workflow step have no hosted run. |
| Git conflict rehearsal | Ran `git merge-file -p` on three synthetic review notes in a disposable directory. It reported one conflict. The resolved note kept both tenant-switch and worker-retry coverage. This is local conflict-resolution evidence. An approved repository PR and reviewer evidence remain pending. |

### PostgreSQL plans

Run the [fixture and query script](postgresql-query-plans.sql) with `psql -X -v ON_ERROR_STOP=1` against a disposable PostgreSQL 17 database with WorkSphere migrations applied. It adds 40 organizations, 400 projects, 80,000 tasks, and 80,000 audit events in a transaction and rolls back the fixture. The [captured plans](postgresql-query-plans.txt) retained default planner settings.

| Query pattern | Execution | Observed plan |
|---|---:|---|
| Tenant project status filter | 0.096 ms | Organization/status index and sort |
| Project task status and priority | 0.154 ms | Project/status/priority index and sort by due date |
| Latest tenant audit entries | 0.062 ms | Backward scan of the organization/time index |
| Tenant project progress totals | 12.662 ms | Hash join with sequential task scan |

These are single-run warm-buffer measurements using synthetic data. The progress query scanned 80,208 task rows and returned totals for ten projects. Recheck on representative distributions and concurrent load before drawing a production capacity conclusion or proposing an index.

### Incident and recovery evidence

1. Recorded healthy API liveness and readiness in the disposable stack. Paused only its PostgreSQL container. The stalled database connection caused a generic readiness `503` after 3,112 ms end to end, while liveness still returned `200`. These measurements include the Next.js proxy.
2. Resumed PostgreSQL and confirmed readiness returned `200`. Then stopped and started the API, worker, PostgreSQL, and Redis. The fixture counts and persisted markers agreed after recovery.
3. Re-ran the locked-row capstone, forced outbox rollback, outbox replay, Redis network outage and worker replacement, tenant denial, and the simulated invitation provider failure cases in the full API suite. See the [concurrency tests](../apps/api/src/modules/tasks/task.concurrency.integration.test.ts), [Redis tests](../apps/api/src/jobs/domain-queue.integration.test.ts), and [invitation delivery tests](../apps/api/src/modules/invitations/invitation-email.service.test.ts).
4. For the review, demonstrate the two authorized edits, show the winning version and its audit/outbox event, replay delivery, and show a single notification. Follow with the readiness fault and recovery checks. A supervised review or integrated recording remains outstanding.

The December 12 verification below is retained for historical evidence.

The December 12, 2026 check used synthetic fixtures, fresh localhost PostgreSQL, and localhost FastAPI. It did not use production data.

| Check | Command | Observed result |
|---|---|---|
| PostgreSQL migration chain | `npm run db:deploy` with disposable `worksphere_task_test` | All four local migrations applied to an empty database. Legacy-data upgrade and recovery evidence are separate. |
| API | `npm run lint --workspace=@worksphere/api`, `npm run build --workspace=@worksphere/api`, `npm run test --workspace=@worksphere/api` | TypeScript and build passed. 115 tests passed in 22 files, including live PostgreSQL and FastAPI integration. |
| Web | `npm run lint --workspace=@worksphere/web`, `npm exec --workspace=@worksphere/web -- tsc --noEmit`, `npm run test --workspace=@worksphere/web` | Lint and TypeScript passed. 11 tests passed in three files. |
| Python | `python -m pytest tests -q` from `services/analytics` with automatic third-party plugin loading disabled | 47 passed. One Starlette TestClient deprecation warning. |
| Activity benchmark | `python -m benchmarks.benchmark_task_activity --tasks 500000` | Correctness passed for 1,000,000 rows, 89.21 MiB of input, 35.16 s, 28,438 rows/s, 26.05 MiB peak RSS. |
| Compose configuration | `docker compose config --quiet` with synthetic local JWT and analytics values | Passed. |
| Legacy upgrade | Apply only the original migration to disposable PostgreSQL, seed synthetic records, then run `npm run db:deploy` | All three pending migrations applied. The existing user hash, organization membership, task and invitation remained. Legacy tasks gained version 1, invitation timestamps remained nullable, and the partial index rejected a second pending invitation while accepting historical rows. |
| Redis worker baseline | `npm run test --workspace=@worksphere/api -- src/jobs/domain-queue.integration.test.ts` against disposable Redis | Prior baseline verified worker replacement, duplicate enqueue suppression and retry after a transient failure. |
| Local container and browser baseline | `docker compose -p worksphere-assessment-local build`, `up -d --wait`, then `npm run test:e2e --workspace=@worksphere/web` | All images built, API and FastAPI readiness and login returned 200, Redis returned PONG. Runtime UIDs were 1000, 1000 and 10001. The 390-pixel browser journey passed with registration, task completion, analytics retry, tenant denial and logout. |
| Assessment 07 API | `npm run lint --workspace=@worksphere/api`, `npm run build --workspace=@worksphere/api`, `npm run test --workspace=@worksphere/api` | Lint, type checking and build passed. 118 tests passed across 23 files with disposable PostgreSQL, Redis and FastAPI. |
| Assessment 07 web | `npm run lint --workspace=@worksphere/web`, `npm exec --workspace=@worksphere/web -- tsc --noEmit`, `npm run test --workspace=@worksphere/web` | Lint and TypeScript passed. 20 tests passed in six files, including live-event deduplication and reconnect cleanup. |
| Assessment 07 browser and containers | Build current images and run the 390-pixel Playwright journey against disposable Compose | Passed. A second tab received task creation and completion without reload. The browser retried a failed direct analytics request and then completed a queued refresh through the separate worker. The build and browser test used a temporary copy outside OneDrive to avoid file-transfer and test-discovery errors. |

To reproduce the cross-service API suite, apply migrations to the disposable database. Point both `AUTH_LIFECYCLE_TEST_DATABASE_URL` and `TASK_CONCURRENCY_TEST_DATABASE_URL` at it. Follow [the analytics README](../services/analytics/README.md) to run the local FastAPI service and opt into its integration test. The CI workflow produces per-suite JUnit artifacts on the next authorized run.

## Browser journeys for Assessments 01 and 12

Run against a **new, disposable** local Compose project with synthetic environment values and delivery disabled. Apply existing migrations and load the synthetic platform administrator in that project's PostgreSQL container. This fixture deliberately creates a privileged test account. Use it only in the disposable project.

```sh
docker compose -p worksphere-browser-journeys up -d --build --wait
docker compose -p worksphere-browser-journeys exec -T api npm run db:deploy
docker compose -p worksphere-browser-journeys exec -T postgres psql -v ON_ERROR_STOP=1 -U worksphere -d worksphere < apps/web/e2e/platform-admin.fixture.sql
npm exec --workspace=@worksphere/web -- playwright install chromium
npm run test:e2e --workspace=@worksphere/web
docker compose -p worksphere-browser-journeys stop
```

In PowerShell, pipe `Get-Content -Raw apps/web/e2e/platform-admin.fixture.sql` to the PostgreSQL command. Set `STORAGE_DRIVER=local` and leave `RESEND_API_KEY` unset. The Playwright configuration rejects non-loopback origins. On Windows, `WORKSPHERE_TEST_USE_CHROME=1` selects installed Chrome. If OneDrive prevents discovery, run from a temporary local copy of the source or the Playwright configuration and spec folder.

The browser suite exercises the organization owner, project manager, team member, auditor, and platform administrator. Invite rejection covers the wrong account, a revoked token, and replay of a used token. Authorization is checked through the actual Express API and PostgreSQL. The organization switch test delays the real session check so it can assert that the previous tenant's UI is absent during the transition. Keyboard tests cover the narrow-screen menu focus loop, Escape, and focus transfer to the chosen section.

The fresh disposable Compose rerun passed **all 7 Playwright journeys in 23.9 seconds**, including invitation acceptance after sign-in, revoked and replayed invitations, assignment and reassignment, tenant switching, keyboard focus, all five roles, and the existing live-update and queued-analytics journey. The browser run used Chrome and a temporary project copy outside OneDrive. The current Docker images rebuilt successfully.

The same verification batch passed **118 API tests across 23 files** against a separate freshly migrated PostgreSQL test database with disposable Redis and FastAPI. Web lint, TypeScript, `git diff --check`, and **25 web tests across eight files** passed. Five web cases use React Testing Library and jsdom to exercise keyboard focus and invitation states with the API and Next.js navigation stubbed. Run `npm run test --workspace=@worksphere/web` with Node 22.13 or later.

## Incident evidence from local tests

| Drill | Observed outcome | Recovery and remaining evidence |
|---|---|---|
| Stale task write | One of two competing edits committed. The other returned `409` and the winning edit retained its audit and outbox records. | Reload the task and reconcile edits. A two-browser walkthrough is pending. |
| Outbox failure during edit | Injected outbox persistence failure returned a generic error and rolled back the task and audit records. Logs recorded a request ID. | Fix the dependency before retrying the edit. |
| Duplicate outbox processing | Replayed task event did not create a duplicate notification. | The outbox remained the notification source of truth and uses stable event/delivery keys. |
| Redis outage and worker replacement | The local TCP proxy refused Redis connections and the replacement BullMQ worker did not pick up work while disconnected. The queued job completed after reconnecting and retried a transient failure. Duplicate enqueue of the same job ID did not produce an extra delivery. | This test simulates loss of network connectivity to a running Redis process. Redis disk loss and crash durability are separate. |
| Tenant-scoped workspace stream | An out-of-tenant subscription returned 404. A team member saw visible task and project changes and received only a heartbeat for a hidden task or unchanged snapshot. | On reconnect the client requests a fresh authorized snapshot. |
| Queued analytics | Repeat submissions returned the same job ID. A different member could not retrieve it. The worker took the pending job and returned a real FastAPI summary. | The existing direct summary remains available when Redis is unreachable. |
| Unavailable analytics | An upstream failure returned a generic `502`. Unauthorized tenant requests made no outbound analytics calls. | Validate the service with the protected local summary flow after recovery. |
| Invitation delivery failure | Simulated provider failure preserved the invitation lifecycle and reported delivery failure safely. | Capture a controlled provider sandbox demonstration when authorized. |
| PostgreSQL not ready | Readiness test returned a generic `503` for an unavailable or timed-out probe. | The earlier localhost stalled-handshake check measured approximately one second. A live database latency and recovery drill is pending. |

## Demo walkthrough

1. Register synthetic owner and member accounts. Demonstrate protected navigation and a cross-tenant denial.
2. Create an organization and project, invite the member, assign a task and open that task in two authorized sessions.
3. Submit one edit and then submit the stale edit. Show the conflict, reload, and display the audit and notification evidence.
4. Transition a task to completed and refresh analytics. Demonstrate measured and missing cycle times and an unassigned workload row.
5. Show health and readiness and explain the outbox, Redis worker, and database ownership. Show the offline export and the benchmark result.
6. Capture the recording or schedule a live review. Attach the test run, fixture instructions, known limitations, and approved release evidence.

See the [completion tracker](ASSESSMENT_COMPLETION_TRACKER.md) for missing evidence and the [production checklist](PRODUCTION_APPROVAL_CHECKLIST.md) for release gates.
