# Assessment 09 — Docker and environments

The WorkSphere Assessment Handbook v1.0 requires containerized application and data services, multi-stage builds, non-root runtime users, health checks, persistence, internal networking, and reproducible local and staging configuration.

## Reproduce the local rehearsal

Use Docker with Compose 2.24.4 or newer and PowerShell 7. Run from the repository root on a Docker host with the developer ports free. The staging ports can be overridden.

```powershell
pwsh -NoProfile -File scripts/verify-compose-environments.ps1 -StagingWebPort 13300 -StagingAnalyticsPort 18300
```

The script builds and runs two new named Compose projects, with unique disposable PostgreSQL, JWT, and analytics credentials. It uses a temporary empty env file, disables outbound email, and uses local attachment storage. It checks readiness and protected routes, proves that a staging database row is absent from the developer database, and tests shutdown, restarts, and persistence. The authenticated job check uses a short-lived token from a synthetic account over loopback with no token values in the output. The script stops its own projects and retains their volumes. The public demo is a separate project.

For a manual staging run, use a fresh Compose project name and set `JWT_SECRET`, `ANALYTICS_SERVICE_SECRET`, and `WORKSPHERE_POSTGRES_PASSWORD` to separate random values in a private environment. Use a URL-safe password such as random hexadecimal, because the PostgreSQL password is also interpolated into the internal connection URI. The password setting initializes a fresh PostgreSQL volume. Changing it in the environment does not rotate existing PostgreSQL users.

```powershell
docker compose -p worksphere-staging-rehearsal -f docker-compose.yml -f docker-compose.staging.yml config --quiet
docker compose -p worksphere-staging-rehearsal -f docker-compose.yml -f docker-compose.staging.yml up -d --build --wait
docker compose -p worksphere-staging-rehearsal -f docker-compose.yml -f docker-compose.staging.yml exec -T api npm run db:deploy
docker compose -p worksphere-staging-rehearsal -f docker-compose.yml -f docker-compose.staging.yml stop
```

## Configuration and parity

| Area | Developer and independent local staging | Repository Render Blueprint |
|---|---|---|
| Images | Multi-stage Next.js, Express/worker, and FastAPI images. PostgreSQL 17 and Redis 7 use upstream images and drop privileges when their daemons start. | References the same application Dockerfiles. PostgreSQL and Key Value are managed services. |
| API and worker | Separate containers. The API probes PostgreSQL readiness, and Compose startup waits for healthy dependencies. The worker is checked by completing an actual queued job. Migrations are an explicit command for the rehearsal database. | API and worker share the startup command in the API image. Its default command runs migrations before starting both. Blueprint health checks use API and analytics liveness. |
| Networking | Separate web, analytics, and data networks. Staging PostgreSQL and Redis are on an internal data network. Staging web and analytics publish only to loopback. Redis is isolated by the project network and has no standalone password in this Compose setup. | Separate Render services and managed connections. Actual runtime network settings were outside this local rehearsal. |
| Persistence | Separate project volumes for PostgreSQL, Redis AOF, and shared API/worker attachments. | The Blueprint configures Redis persistence off and declares no persistent disk for attachments. Managed database recovery and attachment storage require separate evidence. |
| Routing and secrets | Next.js rewrites the API through Compose DNS. Synthetic credentials, local attachment storage, and no email delivery. | Blueprint supplies service URLs and environment references. HTTPS, deployed credential values, external providers, and cold starts require hosted verification. |

References: [Compose startup ordering](https://docs.docker.com/compose/how-tos/startup-order/), [Compose file merging](https://docs.docker.com/reference/compose-file/merge/), and [Docker on Render](https://render.com/docs/docker).

## Focused regressions

On December 15, 2026, the API readiness tests passed 3 of 3 and FastAPI health/readiness tests passed 9 of 9. The existing public synthetic demo responded with HTTP 200 at `/login` during the local verification.

Docker Compose 5.8.1 built and started the developer and staging projects from fresh volumes and applied all four checked-in migrations to each disposable database. The run verified six non-root services, staging credentials and port isolation, and an anonymous API rejection. PostgreSQL loss produced readiness HTTP 503 while liveness stayed HTTP 200. Redis loss produced HTTP 503 for queue submission. After Redis and FastAPI recovered, the worker completed an authenticated analytics job. The API, worker, and FastAPI exited with code 0 after SIGTERM. Next.js completed its shutdown path and reported the signal-derived exit code 143.

The PostgreSQL row, Redis AOF key, and shared attachment bytes survived forced recreation. The staging login page returned HTTP 200 afterward. The recorded Compose project names were `worksphere-a09-local-d231bdf3` and `worksphere-a09-stage-d231bdf3`. The rehearsal stopped both projects and kept their volumes.

## Learner demonstration

Show the two project names, prove that staging data survives recreation and stays out of the developer database, and explain the difference between liveness and readiness during a PostgreSQL outage. Keep environment values out of screenshots and recordings. No independent hosted staging environment was verified.
