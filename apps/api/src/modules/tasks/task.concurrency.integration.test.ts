import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import { testAccessToken } from "../../test/auth-fixtures.js";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { prisma as database } from "../../db/prisma.js";

const databaseUrl = process.env.TASK_CONCURRENCY_TEST_DATABASE_URL;
const secret = "worksphere-task-concurrency-test-secret";

// This suite writes fixtures and replays an outbox event. Use an isolated,
// migrated test database with no other workers running.
describe.skipIf(!databaseUrl)("task concurrency on PostgreSQL", () => {
  let prisma: typeof database;
  let app: Express;
  let processOutbox: typeof import("../../jobs/domain-worker.js").processOutbox;
  let organizationId: string;
  let projectId: string;
  let taskId: string;
  let ownerId: string;
  let managerId: string;
  let ownerSessionId: string;
  let managerSessionId: string;
  let assigneeId: string;
  let taskPath: string;

  beforeAll(async () => {
    const url = new URL(databaseUrl!);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
      url.pathname !== "/worksphere_task_test") {
      throw new Error("Use an isolated local database named worksphere_task_test.");
    }
    vi.stubEnv("DATABASE_URL", databaseUrl);
    vi.stubEnv("JWT_SECRET", secret);
    ({ prisma } = await import("../../db/prisma.js"));
    ({ app } = await import("../../app.js"));
    ({ processOutbox } = await import("../../jobs/domain-worker.js"));

    const identifier = randomUUID();
    const [owner, manager, assignee] = await Promise.all(
      ["owner", "manager", "assignee"].map((role) => prisma.user.create({
        data: {
          name: role,
          email: `${role}-${identifier}@example.test`,
          passwordHash: "test-fixture"
        }
      }))
    );
    ownerId = owner.id;
    managerId = manager.id;
    assigneeId = assignee.id;
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    const [ownerSession, managerSession] = await Promise.all([ownerId, managerId].map((userId) =>
      prisma.authSession.create({ data: { userId, expiresAt } })
    ));
    ownerSessionId = ownerSession.id;
    managerSessionId = managerSession.id;
    const organization = await prisma.organization.create({
      data: {
        name: "Task concurrency integration",
        slug: `task-concurrency-${identifier}`,
        memberships: { create: [
          { userId: ownerId, role: "ORGANIZATION_OWNER" },
          { userId: managerId, role: "PROJECT_MANAGER" },
          { userId: assigneeId, role: "TEAM_MEMBER" }
        ] }
      }
    });
    organizationId = organization.id;
    const project = await prisma.project.create({ data: { name: "Test project", organizationId } });
    projectId = project.id;
  });

  beforeEach(async () => {
    const task = await prisma.task.create({
      data: {
        title: "Original task",
        description: "Original description",
        projectId,
        createdById: ownerId,
        assigneeId,
        dueAt: new Date("2099-01-01T00:00:00.000Z")
      }
    });
    taskId = task.id;
    taskPath = `/api/v1/organizations/${organizationId}/projects/${projectId}/tasks/${taskId}`;
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await prisma?.$disconnect();
  });

  function update(userId: string, changes: object, statusOnly = false, path = taskPath) {
    const token = testAccessToken(secret, userId, userId === ownerId ? ownerSessionId : managerSessionId, 300);
    return request(app).patch(statusOnly ? `${path}/status` : path)
      .set("Authorization", `Bearer ${token}`)
      .send(changes);
  }

  const analyticsUrl = process.env.ANALYTICS_INTEGRATION_TEST_URL;
  const redisUrl = process.env.REDIS_INTEGRATION_TEST_URL;

  it("filters nested tasks and counts by each member's visibility and keeps other tenants hidden", async () => {
    const other = await prisma.user.create({ data: {
      name: "Other member", email: `${randomUUID()}@example.test`, passwordHash: "test-fixture"
    } });
    await prisma.organizationMembership.create({ data: { organizationId, userId: other.id, role: "TEAM_MEMBER" } });
    const memberIds = [assigneeId, other.id];
    for (const userId of memberIds) {
      await prisma.projectMembership.upsert({
        where: { projectId_userId: { projectId, userId } },
        update: {},
        create: { projectId, userId, role: "MEMBER" }
      });
    }
    // Both members can see the same parent, one as its creator and one as assignee.
    await prisma.task.update({ where: { id: taskId }, data: { createdById: other.id } });
    const children = await Promise.all(memberIds.map((userId) => prisma.task.create({ data: {
      title: "Member-specific child", parentId: taskId, projectId, createdById: ownerId, assigneeId: userId
    } })));
    await prisma.task.create({ data: {
      title: "Hidden grandchild", parentId: children[0].id, projectId, createdById: ownerId, assigneeId: other.id
    } });

    for (const [i, userId] of memberIds.entries()) {
      const session = await prisma.authSession.create({ data: { userId, expiresAt: new Date(Date.now() + 60_000) } });
      const authorization = `Bearer ${testAccessToken(secret, userId, session.id, 300)}`;
      const detail = await request(app).get(taskPath).set("Authorization", authorization);
      expect(detail.status).toBe(200);
      expect(detail.body.task._count.subtasks).toBe(1);
      expect(detail.body.task.subtasks).toEqual([
        expect.objectContaining({ id: children[i].id, _count: expect.objectContaining({ subtasks: 0 }) })
      ]);
      const list = await request(app).get(taskPath.replace(/\/[^/]+$/, "")).set("Authorization", authorization);
      expect(list.status).toBe(200);
      expect(list.body.tasks).toContainEqual(expect.objectContaining({
        id: taskId, _count: expect.objectContaining({ subtasks: 1 })
      }));
      const foreign = await request(app).get(taskPath.replace(organizationId, "foreign-tenant")).set("Authorization", authorization);
      expect(foreign.status).toBe(404);
    }
    const owner = await request(app).get(taskPath)
      .set("Authorization", `Bearer ${testAccessToken(secret, ownerId, ownerSessionId, 300)}`);
    expect(owner.status).toBe(200);
    expect(owner.body.task._count.subtasks).toBe(2);
  });

  it("rejects self-parenting, descendant cycles, and parents in another project", async () => {
    const child = await prisma.task.create({ data: {
      title: "Child", parentId: taskId, projectId, createdById: ownerId
    } });
    const grandchild = await prisma.task.create({ data: {
      title: "Grandchild", parentId: child.id, projectId, createdById: ownerId
    } });
    const anotherProject = await prisma.project.create({ data: { name: "Other project", organizationId } });
    const foreignParent = await prisma.task.create({ data: {
      title: "Different project parent", projectId: anotherProject.id, createdById: ownerId
    } });
    for (const parentId of [taskId, grandchild.id, foreignParent.id]) {
      expect((await update(ownerId, { version: 1, parentId })).status).toBe(422);
    }
    expect(await prisma.task.findUnique({ where: { id: taskId } })).toMatchObject({ version: 1, parentId: null });
    expect(await prisma.auditLog.count({ where: { resourceId: taskId } })).toBe(0);
    const root = await prisma.task.create({ data: { title: "New parent", projectId, createdById: ownerId } });
    const valid = await update(ownerId, { version: 1, parentId: root.id });
    expect(valid.status).toBe(200);
    expect(valid.body.task).toMatchObject({ version: 2, parentId: root.id });
    expect((await update(ownerId, { version: 1, parentId: null })).status).toBe(409);
  });

  it("serializes competing reparenting of different tasks within the same project", async () => {
    const other = await prisma.task.create({ data: { title: "Other root", projectId, createdById: ownerId } });
    const results = await Promise.all([
      update(ownerId, { version: 1, parentId: other.id }),
      update(managerId, { version: 1, parentId: taskId }, false, taskPath.replace(taskId, other.id))
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 422]);
    const rows = await prisma.task.findMany({ where: { id: { in: [taskId, other.id] } } });
    expect(rows.filter(row => row.parentId !== null)).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { resourceId: { in: [taskId, other.id] } } })).toBe(1);
  });

  it("streams visible task changes and suppresses hidden changes", async () => {
    const expiresAt = new Date(Date.now() + 60_000);
    const session = await prisma.authSession.create({ data: { userId: assigneeId, expiresAt } });
    await prisma.projectMembership.upsert({
      where: { projectId_userId: { projectId, userId: assigneeId } },
      create: { projectId, userId: assigneeId },
      update: {}
    });
    const hidden = await prisma.task.create({ data: { projectId, title: "Hidden", createdById: ownerId } });
    const server = app.listen(0, "127.0.0.1");
    const controller = new AbortController();
    try {
      await new Promise<void>((resolve, reject) => server.once("listening", resolve).once("error", reject));
      const path = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/organizations`;
      const headers = { Authorization: `Bearer ${testAccessToken(secret, assigneeId, session.id, 60)}` };
      const denied = await fetch(`${path}/other-tenant/events`, { headers });
      expect(denied.status).toBe(404);
      const response = await fetch(`${path}/${organizationId}/events`, { headers, signal: controller.signal });
      expect(response.status).toBe(200);
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      async function nextFrame() {
        while (!buffer.includes("\n\n")) {
          const chunk = await reader.read();
          if (chunk.done) {
            throw new Error("Live stream closed unexpectedly");
          }
          buffer += chunk.value;
        }
        const end = buffer.indexOf("\n\n");
        const frame = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        return frame;
      }
      expect(await nextFrame()).toContain('"projects":true,"tasks":true');
      await prisma.task.update({ where: { id: hidden.id }, data: { version: { increment: 1 } } });
      expect(await nextFrame()).toBe(": keep-alive");
      await prisma.task.update({ where: { id: taskId }, data: { version: { increment: 1 } } });
      expect(await nextFrame()).toContain('"projects":false,"tasks":true');
      expect(await nextFrame()).toBe(": keep-alive");
      await prisma.project.update({ where: { id: projectId }, data: { name: "Renamed live project" } });
      expect(await nextFrame()).toContain('"projects":true,"tasks":false');
    } finally {
      controller.abort();
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  }, 20_000);

  it.skipIf(!analyticsUrl || !redisUrl)("queues one analytics job and scopes the result to the requester", async () => {
    const url = new URL(redisUrl!);
    const analytics = new URL(analyticsUrl!);
    if (url.protocol !== "redis:" || url.hostname !== "127.0.0.1" || url.pathname !== "/15" ||
        analytics.protocol !== "http:" || analytics.hostname !== "127.0.0.1") {
      throw new Error("Use disposable loopback Redis and FastAPI services.");
    }
    vi.stubEnv("REDIS_URL", redisUrl);
    vi.stubEnv("ANALYTICS_API_URL", analytics.origin);
    vi.stubEnv("ANALYTICS_SERVICE_SECRET", "worksphere-local-analytics-test-secret");
    const { closeAnalyticsQueue, startAnalyticsWorker } = await import("../../jobs/analytics-queue.js");
    const endpoint = `/api/v1/organizations/${organizationId}/analytics/summary/jobs`;
    const authorization = `Bearer ${testAccessToken(secret, ownerId, ownerSessionId, 300)}`;
    let worker: ReturnType<typeof startAnalyticsWorker> | undefined;
    try {
      const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now());
      const [first, duplicate] = await Promise.all([
        request(app).post(endpoint).set("Authorization", authorization),
        request(app).post(endpoint).set("Authorization", authorization)
      ]).finally(() => clock.mockRestore());
      expect(first.status).toBe(202);
      expect(duplicate.body.jobId).toBe(first.body.jobId);
      const job = `${endpoint}/${first.body.jobId}`;
      expect((await request(app).get(job).set("Authorization", authorization)).body).toEqual({ status: "pending" });
      const otherMember = `Bearer ${testAccessToken(secret, managerId, managerSessionId, 300)}`;
      expect((await request(app).get(job).set("Authorization", otherMember)).status).toBe(404);
      worker = startAnalyticsWorker();
      await expect.poll(async () => (await request(app).get(job).set("Authorization", authorization)).body.status,
        { timeout: 7_000 }).toBe("completed");
      const completed = await request(app).get(job).set("Authorization", authorization);
      expect(completed.body.summary.workload_by_assignee).toBeInstanceOf(Array);
    } finally {
      await worker?.close();
      await closeAnalyticsQueue();
    }
  }, 12_000);

  it.skipIf(!analyticsUrl)("uses recorded task completion in the real FastAPI summary", async () => {
    const url = new URL(analyticsUrl!);
    if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || url.username || url.password) {
      throw new Error("Use a disposable FastAPI service bound to 127.0.0.1.");
    }
    vi.stubEnv("ANALYTICS_API_URL", url.origin);
    vi.stubEnv("ANALYTICS_SERVICE_SECRET", "worksphere-local-analytics-test-secret");
    const token = testAccessToken(secret, ownerId, ownerSessionId, 300);
    const readSummary = () => request(app).get(`/api/v1/organizations/${organizationId}/analytics/summary`)
      .set("Authorization", `Bearer ${token}`);
    const before = await readSummary();
    expect(before.status).toBe(200);

    await prisma.task.update({ where: { id: taskId }, data: { createdAt: new Date(Date.now() - 7_200_000) } });
    expect((await update(ownerId, { version: 1, status: "DONE" }, true)).status).toBe(200);
    const after = await readSummary();

    expect(after.status).toBe(200);
    expect(after.body.summary.completed_with_cycle_time).toBe(before.body.summary.completed_with_cycle_time + 1);
    expect(after.body.summary.workload_by_assignee).toContainEqual(expect.objectContaining({
      assignee_id: assigneeId,
      completed_task_count: 1,
      average_cycle_time_hours: 2
    }));
  });

  it("commits only one concurrent edit across the two endpoints and audits its complete change", async () => {
    const before = await prisma.task.findUniqueOrThrow({ where: { id: taskId } });
    let concurrentRequests: Promise<request.Response[]> | undefined;
    try {
      await prisma.$transaction(async (transaction) => {
        // Hold the row until both requests have read v1 and reached their UPDATE.
        await transaction.$queryRaw`SELECT id FROM "Task" WHERE id = ${taskId} FOR UPDATE`;
        concurrentRequests = Promise.all([
          update(ownerId, { version: 1, title: "Edited title", description: null, dueAt: null }),
          update(managerId, { version: 1, status: "DONE" }, true)
        ]);
        const deadline = Date.now() + 5_000;
        while (Date.now() < deadline) {
          const [result] = await prisma.$queryRaw<{ waiting: number }[]>`
            SELECT count(*)::int AS waiting
            FROM pg_stat_activity
            WHERE datname = current_database()
              AND wait_event_type = 'Lock'
              AND query LIKE 'UPDATE%Task%'
          `;
          if (result.waiting === 2) {
            return;
          }
          await delay(20);
        }
        throw new Error("Both concurrent task writes did not reach the row lock.");
      }, { timeout: 8_000 });
    } finally {
      await concurrentRequests;
    }
    const results = await concurrentRequests!;

    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
    const winner = results.find(({ status }) => status === 200)!;
    const after = await prisma.task.findUniqueOrThrow({ where: { id: taskId } });
    expect(after.version).toBe(2);
    expect(winner.body.task.version).toBe(after.version);
    const audit = await prisma.auditLog.findMany({ where: { resourceType: "task", resourceId: taskId } });
    expect(audit).toHaveLength(1);
    expect(audit[0].metadata).toEqual(JSON.parse(JSON.stringify({
      projectId,
      before,
      after,
      ...(after.status === "DONE" ? { status: after.status } : {})
    })));
    const outbox = await prisma.domainEventOutbox.findMany({ where: {
      OR: [{ eventKey: `task-updated-${taskId}-v2` }, { eventKey: `task-status-${taskId}-v2` }]
    } });
    expect(outbox).toHaveLength(1);
    expect(outbox[0].eventType).toBe(audit[0].action);
  }, 12_000);

  it("rolls back the task and audit if the outbox write fails", async () => {
    const queue = await import("../../jobs/domain-queue.js");
    const originalEnqueue = queue.enqueueDomainEvent;
    const failure = vi.spyOn(queue, "enqueueDomainEvent").mockImplementationOnce(async (...args) => {
      await originalEnqueue(...args);
      throw new Error("Simulated failure after writing to the outbox");
    });
    try {
      const response = await update(ownerId, { version: 1, title: "Must roll back" });
      expect(response.status).toBe(500);
      expect(await prisma.task.findUniqueOrThrow({ where: { id: taskId } })).toMatchObject({
        title: "Original task", version: 1
      });
      expect(await prisma.auditLog.count({ where: { resourceId: taskId } })).toBe(0);
      expect(await prisma.domainEventOutbox.count({
        where: { eventKey: `task-updated-${taskId}-v2` }
      })).toBe(0);
    } finally {
      failure.mockRestore();
    }
  });

  it("does not duplicate a notification when the same outbox event is processed again", async () => {
    const first = await update(ownerId, { version: 1, status: "IN_PROGRESS" }, true);
    expect(first.status).toBe(200);
    const eventKey = `task-status-${taskId}-v2`;
    await processOutbox();

    // Simulate a worker restart after notification insertion but before acknowledgement.
    await prisma.domainEventOutbox.update({
      where: { eventKey },
      data: { status: "PROCESSING", claimedAt: new Date(0), claimToken: randomUUID(), processedAt: null }
    });
    await processOutbox();
    expect(await prisma.domainEventOutbox.findUniqueOrThrow({ where: { eventKey } }))
      .toMatchObject({ status: "COMPLETED", attempts: 2 });

    const second = await update(managerId, { version: 2, status: "DONE" }, true);
    expect(second.status).toBe(200);
    await processOutbox();
    const notifications = await prisma.notification.findMany({
      where: { userId: assigneeId, dedupeKey: { startsWith: `task-task-status-${taskId}-v` } },
      select: { dedupeKey: true }
    });
    expect(notifications.map(({ dedupeKey }) => dedupeKey).sort()).toEqual([
      `task-${eventKey}-${assigneeId}`,
      `task-task-status-${taskId}-v3-${assigneeId}`
    ]);
  });

  it("pages scoped collections, finds eligible parents, and aggregates reports beyond 100 rows", async () => {
    const prefix = "Scale fixture";
    const previousDone = await prisma.task.count({ where: { projectId, status: "DONE" } });
    const projectCount = 25;
    await prisma.project.createMany({ data: Array.from({ length: projectCount }, (_, index) => ({
      name: `${prefix} ${String(index).padStart(2, "0")}`, organizationId
    })) });
    const target = await prisma.task.create({ data: { title: "Scale tree root", projectId, createdById: ownerId } });
    await prisma.task.create({ data: { title: "Scale forbidden descendant", projectId, createdById: ownerId, parentId: target.id } });
    await prisma.task.createMany({ data: Array.from({ length: 1200 }, (_, index) => ({
      id: randomUUID(), title: `${prefix} ${String(index).padStart(4, "0")}`, projectId, createdById: ownerId,
      status: index < 400 ? "DONE" : "TODO", assigneeId: index === 1199 ? assigneeId : null
    })) });
    await prisma.auditLog.createMany({ data: Array.from({ length: 1300 }, (_, index) => ({
      organizationId, actorId: ownerId, resourceType: "task", resourceId: target.id,
      action: index < 1200 ? "task.created" : "task.status_changed",
      metadata: index < 1200 ? {} : { before: { status: "TODO" }, after: { status: "DONE" } }
    })) });
    const headers = `Bearer ${testAccessToken(secret, ownerId, ownerSessionId, 300)}`;
    const projects = `/api/v1/organizations/${organizationId}/projects`;
    const list = `${projects}/${projectId}/tasks`;
    const analytics = `/api/v1/organizations/${organizationId}/analytics`;
    const projectPage = await request(app).get(projects).query({ search: prefix, sort: "name", page: 2, pageSize: 20 }).set("Authorization", headers);
    expect(projectPage.status).toBe(200);
    expect(projectPage.body.projects.map((project: { name: string }) => project.name))
      .toEqual(Array.from({ length: 5 }, (_, index) => `${prefix} ${index + 20}`));
    expect(projectPage.body.pagination.hasNext).toBe(false);
    const page = await request(app).get(list).query({ search: prefix, status: "DONE", sort: "title", page: 2, pageSize: 20 }).set("Authorization", headers);
    expect(page.status).toBe(200);
    expect(page.body.tasks[0].title).toBe("Scale fixture 0020");
    expect(page.body.pagination.hasNext).toBe(true);
    expect((await request(app).get(list).query({ sort: "invalid" }).set("Authorization", headers)).status).toBe(400);
    const candidate = await request(app).get(`${list}/${target.id}/parent-candidates`).query({ search: "fixture 1199" }).set("Authorization", headers);
    expect(candidate.status).toBe(200);
    expect(candidate.body.tasks).toEqual([{ id: expect.any(String), title: "Scale fixture 1199" }]);
    const excluded = await request(app).get(`${list}/${target.id}/parent-candidates`).query({ search: "Scale forbidden" }).set("Authorization", headers);
    expect(excluded.body.tasks).toEqual([]);
    const progress = await request(app).get(`${analytics}/project-progress`).query({ projectIds: projectId }).set("Authorization", headers);
    expect(progress.body.progress).toContainEqual({ projectId, status: "DONE", count: previousDone + 400 });
    const trends = await request(app).get(`${analytics}/task-trends?days=7`).set("Authorization", headers);
    expect(trends.status).toBe(200);
    expect(trends.body.days.reduce((total: number, entry: { created: number }) => total + entry.created, 0)).toBeGreaterThanOrEqual(1200);
    expect(trends.body.days.reduce((total: number, entry: { completed: number }) => total + entry.completed, 0)).toBeGreaterThanOrEqual(100);
    const memberSession = await prisma.authSession.create({ data: { userId: assigneeId, expiresAt: new Date(Date.now() + 60_000) } });
    await prisma.projectMembership.upsert({
      where: { projectId_userId: { projectId, userId: assigneeId } }, update: {},
      create: { projectId, userId: assigneeId, role: "MEMBER" }
    });
    const memberHeaders = `Bearer ${testAccessToken(secret, assigneeId, memberSession.id, 300)}`;
    const visible = await request(app).get(list).query({ search: prefix, sort: "title" }).set("Authorization", memberHeaders);
    expect(visible.status).toBe(200);
    expect(visible.body.tasks.map((task: { title: string }) => task.title)).toEqual(["Scale fixture 1199"]);
    expect((await request(app).get(`${list}/${visible.body.tasks[0].id}/parent-candidates`).set("Authorization", memberHeaders)).status).toBe(403);
    expect((await request(app).get(`${analytics}/task-trends?days=7`).set("Authorization", memberHeaders)).status).toBe(403);
    expect((await request(app).get(`${analytics.replace(organizationId, "another-tenant")}/task-trends?days=7`).set("Authorization", headers)).status).toBe(404);
    const assignedTask = visible.body.tasks[0] as { id: string };
    const removed = await request(app).delete(`${projects}/${projectId}/members/${assigneeId}`).set("Authorization", headers);
    expect(removed.status).toBe(204);
    expect(await prisma.task.findUnique({ where: { id: assignedTask.id } })).toMatchObject({ assigneeId });
    expect(await prisma.auditLog.count({ where: { organizationId, resourceId: target.id } })).toBe(1300);
    expect((await request(app).get(`${list}/${assignedTask.id}`).set("Authorization", memberHeaders)).status).toBe(404);
    const afterRemoval = await update(ownerId, { version: 1, status: "IN_PROGRESS" }, true, `${list}/${assignedTask.id}`);
    expect(afterRemoval.status).toBe(200);
    await processOutbox();
    expect(await prisma.notification.count({ where: { dedupeKey: `task-task-status-${assignedTask.id}-v2-${assigneeId}` } })).toBe(0);
  }, 20_000);
});
