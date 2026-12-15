\set ON_ERROR_STOP on
-- Run only in a disposable WorkSphere database with the existing migrations applied.
-- The fixture and its statistics are rolled back when the session finishes.
BEGIN;
INSERT INTO "Organization" (id, name, slug, "updatedAt")
SELECT 'plan-org-' || n, 'Plan fixture ' || n, 'plan-fixture-' || n, now()
FROM generate_series(1, 40) AS n;
INSERT INTO "Project" (id, "organizationId", name, status, "updatedAt")
SELECT 'plan-project-' || n, 'plan-org-' || (1 + ((n - 1) % 40)),
       'Project ' || n, CASE WHEN n % 3 = 0 THEN 'COMPLETED' ELSE 'ACTIVE' END::"ProjectStatus", now()
FROM generate_series(1, 400) AS n;
INSERT INTO "Task" (id, "projectId", title, status, priority, "dueAt", "updatedAt")
SELECT 'plan-task-' || n, 'plan-project-' || (1 + ((n - 1) % 400)),
       'Task ' || n, CASE WHEN (n / 400) % 4 = 0 THEN 'DONE' ELSE 'TODO' END::"TaskStatus",
       CASE WHEN (n / 400) % 5 = 0 THEN 'HIGH' ELSE 'MEDIUM' END::"TaskPriority",
       now() + ((n / 400) - 100) * interval '1 day', now()
FROM generate_series(1, 80000) AS n;
INSERT INTO "AuditLog" (id, "organizationId", action, "resourceType", "resourceId", "createdAt")
SELECT 'plan-audit-' || n, 'plan-org-' || (1 + ((n - 1) % 40)),
       'task.updated', 'task', 'plan-task-' || n, now() - n * interval '1 minute'
FROM generate_series(1, 80000) AS n;
ANALYZE "Project", "Task", "AuditLog";
\echo Tenant project status and ordered page
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name, status FROM "Project"
WHERE "organizationId" = 'plan-org-7' AND status = 'ACTIVE'
ORDER BY "createdAt" DESC, id DESC LIMIT 20;
\echo Project task status and priority with due-date sorting
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, title, status, priority FROM "Task"
WHERE "projectId" = 'plan-project-7' AND status = 'TODO' AND priority = 'HIGH'
ORDER BY "dueAt" ASC, id ASC LIMIT 20;
\echo Tenant audit feed ordered by newest first
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, action, "createdAt" FROM "AuditLog"
WHERE "organizationId" = 'plan-org-7' ORDER BY "createdAt" DESC LIMIT 25;
\echo Tenant project progress aggregation
EXPLAIN (ANALYZE, BUFFERS)
SELECT p.id, count(t.id), count(t.id) FILTER (WHERE t.status = 'DONE')
FROM "Project" p LEFT JOIN "Task" t ON t."projectId" = p.id
WHERE p."organizationId" = 'plan-org-7' GROUP BY p.id;
ROLLBACK;
