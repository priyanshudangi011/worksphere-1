import { activeTestSession, testAccessToken } from "../../test/auth-fixtures.js";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";
import { OrganizationRole } from "../../generated/client.js";

const mocks = vi.hoisted(() => ({
  membershipFindUnique: vi.fn(),
  projectFindMany: vi.fn(),
  queryRaw: vi.fn(),
  fetch: vi.fn()
}));

vi.mock("../../db/prisma.js", () => ({
  prisma: {
    authSession: activeTestSession,
    organizationMembership: { findUnique: mocks.membershipFindUnique },
    project: { findMany: mocks.projectFindMany },
    $queryRaw: mocks.queryRaw
  }
}));

const secret = "worksphere-analytics-test-secret-at-least-32";
const serviceCredential = "x".repeat(32);
const organizationId = "analytics-org";
const userId = "analytics-user";
const summary = {
  project_count: 1,
  active_project_count: 1,
  task_count: 1,
  completed_task_count: 1,
  overdue_task_count: 0,
  task_completion_rate: 100,
  completed_with_cycle_time: 1,
  average_cycle_time_hours: 2,
  workload_by_assignee: [{
    assignee_id: userId,
    task_count: 1,
    open_task_count: 0,
    completed_task_count: 1,
    overdue_task_count: 0,
    completed_with_cycle_time: 1,
    average_cycle_time_hours: 2
  }]
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("JWT_SECRET", secret);
  vi.stubEnv("ANALYTICS_API_URL", "http://analytics:8000");
  vi.stubEnv("ANALYTICS_SERVICE_SECRET", serviceCredential);
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.membershipFindUnique.mockResolvedValue({ role: OrganizationRole.AUDITOR });
  mocks.projectFindMany.mockResolvedValue([{
    status: "ACTIVE",
    tasks: [{
      id: "task-1",
      status: "DONE",
      assigneeId: userId,
      dueAt: new Date("2026-03-01T00:00:00.000Z"),
      createdAt: new Date("2026-03-01T00:00:00.000Z")
    }]
  }]);
  mocks.queryRaw.mockResolvedValue([{ taskId: "task-1", completedAt: new Date("2026-03-01T02:00:00.000Z") }]);
  mocks.fetch.mockResolvedValue({
    ok: true,
    json: async () => summary
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("tenant-scoped analytics API", () => {
  it("only sends the authenticated tenant's project data to analytics", async () => {
    const token = testAccessToken(secret, userId);
    const response = await request(app)
      .get(`/api/v1/organizations/${organizationId}/analytics/summary`)
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.summary).toEqual(summary);
    expect(mocks.projectFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId } })
    );
    const [url, requestOptions] = mocks.fetch.mock.calls[0];
    expect(url.href).toBe("http://analytics:8000/analytics/summary");
    expect(requestOptions.redirect).toBe("error");
    expect(requestOptions.headers.authorization).toBe(`Bearer ${serviceCredential}`);
    expect(JSON.stringify(response.body)).not.toContain(serviceCredential);
    expect(mocks.queryRaw.mock.calls[0].slice(1)).toEqual(['["task-1"]', organizationId]);
    expect(JSON.parse(requestOptions.body)).toEqual({
      organization_id: organizationId,
      projects: [{
        status: "ACTIVE",
        tasks: [{
          status: "DONE",
          due_date: "2026-03-01",
          assignee_id: userId,
          created_at: "2026-03-01T00:00:00.000Z",
          completed_at: "2026-03-01T02:00:00.000Z"
        }]
      }]
    });
  });

  it("does not call analytics for an organization the user does not belong to", async () => {
    mocks.membershipFindUnique.mockResolvedValue(null);
    const token = testAccessToken(secret, userId);

    const response = await request(app)
      .get(`/api/v1/organizations/${organizationId}/analytics/summary`)
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(404);
    expect(mocks.projectFindMany).not.toHaveBeenCalled();
    expect(mocks.queryRaw).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("scopes team-member analytics to their visible projects and tasks", async () => {
    mocks.membershipFindUnique.mockResolvedValue({ role: OrganizationRole.TEAM_MEMBER });
    mocks.queryRaw.mockResolvedValue([]);

    const response = await request(app)
      .get(`/api/v1/organizations/${organizationId}/analytics/summary`)
      .set("Authorization", `Bearer ${testAccessToken(secret, userId)}`);

    expect(response.status).toBe(200);
    expect(mocks.projectFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { organizationId, members: { some: { userId } } },
      select: expect.objectContaining({
        tasks: expect.objectContaining({
          where: { OR: [{ assigneeId: userId }, { createdById: userId }] }
        })
      })
    }));
    expect(JSON.parse(mocks.fetch.mock.calls[0][1].body).projects[0].tasks[0].completed_at).toBeNull();
  });

  it("rejects an upstream response with invalid workload metrics", async () => {
    mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({
      ...summary, workload_by_assignee: [{ ...summary.workload_by_assignee[0], task_count: -1 }]
    }) });
    const response = await request(app)
      .get(`/api/v1/organizations/${organizationId}/analytics/summary`)
      .set("Authorization", `Bearer ${testAccessToken(secret, userId)}`);

    expect(response.status).toBe(502);
    expect(response.body).toEqual({ error: { message: "Analytics service returned an invalid response." } });
  });

  it.each([undefined, "too-short", `${serviceCredential}\n`])(
    "fails closed when the configured service credential is missing or malformed (case %#)",
    async (configuredCredential) => {
      vi.stubEnv("ANALYTICS_SERVICE_SECRET", configuredCredential);

      const response = await request(app)
        .get(`/api/v1/organizations/${organizationId}/analytics/summary`)
        .set("Authorization", `Bearer ${testAccessToken(secret, userId)}`);

      expect(response.status).toBe(503);
      expect(response.body).toEqual({ error: { message: "Analytics service is unavailable." } });
      expect(mocks.projectFindMany).not.toHaveBeenCalled();
      expect(mocks.fetch).not.toHaveBeenCalled();
    }
  );

  it.each([
    "http://analytics.example.test",
    "https://user:example@analytics.example.test",
    "not a URL"
  ])("refuses to send credentials to an unsafe analytics URL", async (url) => {
    vi.stubEnv("ANALYTICS_API_URL", url);
    const response = await request(app)
      .get(`/api/v1/organizations/${organizationId}/analytics/summary`)
      .set("Authorization", `Bearer ${testAccessToken(secret, userId)}`);

    expect(response.status).toBe(503);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("supports the Render HTTPS endpoint and hides upstream auth errors", async () => {
    vi.stubEnv("ANALYTICS_API_URL", "https://analytics.example.test");
    const readUpstreamBody = vi.fn().mockResolvedValue({ detail: serviceCredential });
    mocks.fetch.mockResolvedValue({ ok: false, status: 401, json: readUpstreamBody });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await request(app)
      .get(`/api/v1/organizations/${organizationId}/analytics/summary`)
      .set("Authorization", `Bearer ${testAccessToken(secret, userId)}`);

    expect(response.status).toBe(502);
    expect(response.body).toEqual({ error: { message: "Analytics service request failed." } });
    expect(mocks.fetch.mock.calls[0][0].href).toBe("https://analytics.example.test/analytics/summary");
    expect(readUpstreamBody).not.toHaveBeenCalled();
    expect(errorLog).not.toHaveBeenCalled();
  });

  it("does not expose credentials if the upstream fetch throws", async () => {
    mocks.fetch.mockRejectedValue(new Error(serviceCredential));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await request(app)
      .get(`/api/v1/organizations/${organizationId}/analytics/summary`)
      .set("Authorization", `Bearer ${testAccessToken(secret, userId)}`);

    expect(response.status).toBe(502);
    expect(JSON.stringify(response.body)).not.toContain(serviceCredential);
    expect(errorLog).not.toHaveBeenCalled();
  });
});
