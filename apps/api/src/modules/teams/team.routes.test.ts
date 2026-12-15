import { activeTestSession, testAccessToken } from "../../test/auth-fixtures.js";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";
import { OrganizationRole, TeamMemberRole } from "../../generated/client.js";

const mocks = vi.hoisted(() => ({
  membershipFindUnique: vi.fn(),
  teamFindMany: vi.fn(),
  teamCreate: vi.fn(),
  auditCreate: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("../../db/prisma.js", () => ({
  prisma: {
    authSession: activeTestSession,
    organizationMembership: { findUnique: mocks.membershipFindUnique },
    team: {
      findMany: mocks.teamFindMany,
      create: mocks.teamCreate
    },
    auditLog: { create: mocks.auditCreate },
    $transaction: mocks.transaction
  }
}));

const secret = "worksphere-team-test-secret-at-least-thirty-two";
const organizationId = "team-org-1";
const userId = "team-owner-1";
const path = `/api/v1/organizations/${organizationId}/teams`;

function token() {
  return testAccessToken(secret, userId);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("JWT_SECRET", secret);
  mocks.membershipFindUnique.mockResolvedValue({
    role: OrganizationRole.ORGANIZATION_OWNER
  });
  mocks.auditCreate.mockResolvedValue({ id: "audit-1" });
  mocks.transaction.mockImplementation((callback) => callback({
    team: { create: mocks.teamCreate },
    auditLog: { create: mocks.auditCreate }
  }));
});

describe("organization team API", () => {
  it("lists teams only within the organization in the route", async () => {
    mocks.teamFindMany.mockResolvedValue([]);

    const response = await request(app)
      .get(path)
      .set("Authorization", `Bearer ${token()}`);

    expect(response.status).toBe(200);
    expect(mocks.teamFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId } })
    );
  });

  it("creates a team with the owner as its lead", async () => {
    mocks.teamCreate.mockResolvedValue({
      id: "team-1",
      organizationId,
      name: "Design",
      slug: "design-12345678",
      createdAt: new Date(),
      updatedAt: new Date(),
      _count: { members: 1 }
    });

    const response = await request(app)
      .post(path)
      .set("Authorization", `Bearer ${token()}`)
      .send({ name: "Design" });

    expect(response.status).toBe(201);
    expect(mocks.teamCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        organizationId,
        members: {
          create: {
            userId,
            role: TeamMemberRole.LEAD
          }
        }
      })
    }));
    expect(mocks.auditCreate).toHaveBeenCalledOnce();
  });

  it("prevents non-owners from creating teams", async () => {
    mocks.membershipFindUnique.mockResolvedValue({ role: OrganizationRole.PROJECT_MANAGER });

    const response = await request(app)
      .post(path)
      .set("Authorization", `Bearer ${token()}`)
      .send({ name: "Restricted team" });

    expect(response.status).toBe(403);
    expect(mocks.teamCreate).not.toHaveBeenCalled();
  });
});
