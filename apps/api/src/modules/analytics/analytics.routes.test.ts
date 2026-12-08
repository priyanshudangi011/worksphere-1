import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";
import { OrganizationRole } from "../../generated/client.js";

const mocks = vi.hoisted(() => ({
  membershipFindUnique: vi.fn(),
  projectFindMany: vi.fn(),
  fetch: vi.fn()
}));

vi.mock("../../db/prisma.js", () => ({
  prisma: {
    organizationMembership: { findUnique: mocks.membershipFindUnique },
    project: { findMany: mocks.projectFindMany }
  }
}));

const secret = "worksphere-analytics-test-secret-at-least-32";
const organizationId = "analytics-org";
const userId = "analytics-user";
const summary = {
  project_count: 1,
  active_project_count: 1,
  task_count: 1,
  completed_task_count: 1,
  overdue_task_count: 0,
  task_completion_rate: 100
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("JWT_SECRET", secret);
  vi.stubEnv("ANALYTICS_API_URL", "http://analytics.local:8000");
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.membershipFindUnique.mockResolvedValue({ role: OrganizationRole.AUDITOR });
  mocks.projectFindMany.mockResolvedValue([{
    status: "ACTIVE",
    tasks: [{ status: "DONE", dueAt: new Date("2026-03-01T00:00:00.000Z") }]
  }]);
  mocks.fetch.mockResolvedValue({
    ok: true,
    json: async () => summary
  });
});

describe("tenant-scoped analytics API", () => {
  it("only sends the authenticated tenant's project data to analytics", async () => {
    const token = jwt.sign({}, secret, { subject: userId, expiresIn: "15m" });
    const response = await request(app)
      .get(`/api/v1/organizations/${organizationId}/analytics/summary`)
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.summary).toEqual(summary);
    expect(mocks.projectFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId } })
    );
    const [, requestOptions] = mocks.fetch.mock.calls[0];
    expect(JSON.parse(requestOptions.body)).toEqual({
      organization_id: organizationId,
      projects: [{
        status: "ACTIVE",
        tasks: [{ status: "DONE", due_date: "2026-03-01" }]
      }]
    });
  });

  it("does not call analytics for an organization the user does not belong to", async () => {
    mocks.membershipFindUnique.mockResolvedValue(null);
    const token = jwt.sign({}, secret, { subject: userId, expiresIn: "15m" });

    const response = await request(app)
      .get(`/api/v1/organizations/${organizationId}/analytics/summary`)
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(404);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
