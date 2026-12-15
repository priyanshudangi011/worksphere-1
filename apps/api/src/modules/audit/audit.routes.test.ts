import { activeTestSession, testAccessToken } from "../../test/auth-fixtures.js";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";
import { OrganizationRole } from "../../generated/client.js";

const mocks = vi.hoisted(() => ({
  membershipFindUnique: vi.fn(),
  auditFindMany: vi.fn(),
  auditCount: vi.fn()
}));

vi.mock("../../db/prisma.js", () => ({
  prisma: {
    authSession: activeTestSession,
    organizationMembership: { findUnique: mocks.membershipFindUnique },
    auditLog: {
      findMany: mocks.auditFindMany,
      count: mocks.auditCount,
      create: vi.fn()
    }
  }
}));

const secret = "worksphere-audit-test-secret-at-least-thirty-two";
const organizationId = "audit-org-1";
const userId = "auditor-1";

function requestWithRole(role: OrganizationRole) {
  const token = testAccessToken(secret, userId);
  mocks.membershipFindUnique.mockResolvedValue({ role });
  return request(app)
    .get(`/api/v1/organizations/${organizationId}/audit-logs?page=2&pageSize=10`)
    .set("Authorization", `Bearer ${token}`);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("JWT_SECRET", secret);
  mocks.auditFindMany.mockResolvedValue([]);
  mocks.auditCount.mockResolvedValue(0);
});

describe("organization audit log API", () => {
  it("allows auditors to read only their organization logs", async () => {
    const response = await requestWithRole(OrganizationRole.AUDITOR);

    expect(response.status).toBe(200);
    expect(response.body.pagination).toEqual({ page: 2, pageSize: 10, total: 0 });
    expect(mocks.auditFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId },
        skip: 10,
        take: 10
      })
    );
  });

  it("denies audit log access to ordinary team members", async () => {
    const response = await requestWithRole(OrganizationRole.TEAM_MEMBER);

    expect(response.status).toBe(403);
    expect(mocks.auditFindMany).not.toHaveBeenCalled();
  });

  it("does not expose audit mutations", async () => {
    const token = testAccessToken(secret, userId);
    mocks.membershipFindUnique.mockResolvedValue({ role: OrganizationRole.AUDITOR });

    const response = await request(app)
      .delete(`/api/v1/organizations/${organizationId}/audit-logs`)
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(404);
    expect(mocks.auditFindMany).not.toHaveBeenCalled();
  });
});
