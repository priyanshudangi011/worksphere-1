import { activeTestSession, testAccessToken } from "../../test/auth-fixtures.js";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";
import { OrganizationRole } from "../../generated/client.js";

const mocks = vi.hoisted(() => ({
  organizationFindMany: vi.fn(),
  organizationFindFirst: vi.fn(),
  organizationUpdateMany: vi.fn(),
  organizationDeleteMany: vi.fn(),
  membershipFindMany: vi.fn(),
  membershipDeleteMany: vi.fn(),
  projectMembershipDeleteMany: vi.fn(),
  teamMembershipDeleteMany: vi.fn(),
  taskUpdateMany: vi.fn(),
  transactionOrganizationCreate: vi.fn(),
  transactionMembershipCreate: vi.fn(),
  membershipFindUnique: vi.fn(),
  transaction: vi.fn(),
  auditCreate: vi.fn()
}));

vi.mock("../../db/prisma.js", () => ({
  prisma: {
    authSession: activeTestSession,
    organization: {
      findMany: mocks.organizationFindMany,
      findFirst: mocks.organizationFindFirst,
      updateMany: mocks.organizationUpdateMany,
      deleteMany: mocks.organizationDeleteMany
    },
    organizationMembership: {
      findUnique: mocks.membershipFindUnique,
      findMany: mocks.membershipFindMany,
      deleteMany: mocks.membershipDeleteMany
    },
    projectMembership: { deleteMany: mocks.projectMembershipDeleteMany },
    teamMembership: { deleteMany: mocks.teamMembershipDeleteMany },
    task: { updateMany: mocks.taskUpdateMany },
    auditLog: {
      create: mocks.auditCreate
    },
    $transaction: mocks.transaction
  }
}));

const secret = "worksphere-organization-test-secret-at-least-32";
const ownerId = "owner-user-1";
const organizationId = "organization-1";

function bearerToken(userId = ownerId) {
  return testAccessToken(secret, userId);
}

function authenticatedRequest(path: string, userId?: string) {
  return request(app)
    .get(path)
    .set("Authorization", `Bearer ${bearerToken(userId)}`);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("JWT_SECRET", secret);
  mocks.auditCreate.mockResolvedValue({ id: "audit-1" });
  mocks.membershipDeleteMany.mockResolvedValue({ count: 0 });
  mocks.projectMembershipDeleteMany.mockResolvedValue({ count: 0 });
  mocks.teamMembershipDeleteMany.mockResolvedValue({ count: 0 });
  mocks.taskUpdateMany.mockResolvedValue({ count: 0 });
  mocks.membershipFindUnique.mockResolvedValue({
    role: OrganizationRole.ORGANIZATION_OWNER
  });
  mocks.transaction.mockImplementation((callback) =>
    callback({
      organization: {
        create: mocks.transactionOrganizationCreate,
        updateMany: mocks.organizationUpdateMany,
        findFirst: mocks.organizationFindFirst,
        deleteMany: mocks.organizationDeleteMany
      },
      organizationMembership: {
        create: mocks.transactionMembershipCreate,
        findUnique: mocks.membershipFindUnique,
        deleteMany: mocks.membershipDeleteMany
      },
      projectMembership: { deleteMany: mocks.projectMembershipDeleteMany },
      teamMembership: { deleteMany: mocks.teamMembershipDeleteMany },
      task: { updateMany: mocks.taskUpdateMany },
      auditLog: { create: mocks.auditCreate }
    })
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("organization API", () => {
  it("creates an organization and its owner membership atomically", async () => {
    const organization = {
      id: organizationId,
      name: "Design Team",
      slug: "design-team-abcd1234",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z")
    };
    mocks.transactionOrganizationCreate.mockResolvedValue(organization);
    mocks.transactionMembershipCreate.mockResolvedValue({});

    const response = await request(app)
      .post("/api/v1/organizations")
      .set("Authorization", `Bearer ${bearerToken()}`)
      .send({ name: " Design Team " });

    expect(response.status).toBe(201);
    expect(response.body.organization).toEqual({
      ...organization,
      createdAt: organization.createdAt.toISOString(),
      updatedAt: organization.updatedAt.toISOString()
    });
    expect(mocks.transactionMembershipCreate).toHaveBeenCalledWith({
      data: {
        organizationId,
        userId: ownerId,
        role: OrganizationRole.ORGANIZATION_OWNER
      }
    });
    expect(mocks.transactionOrganizationCreate).toHaveBeenCalledWith({
      data: {
        name: "Design Team",
        slug: expect.stringMatching(/^design-team-[a-f0-9]{8}$/)
      },
      select: {
        id: true,
        name: true,
        slug: true,
        createdAt: true,
        updatedAt: true
      }
    });
    expect(mocks.transaction).toHaveBeenCalledOnce();
  });

  it("returns only organizations that have a membership for the current user", async () => {
    mocks.organizationFindMany.mockResolvedValue([]);

    const response = await authenticatedRequest("/api/v1/organizations");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ organizations: [] });
    expect(mocks.organizationFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { memberships: { some: { userId: ownerId } } },
        select: {
          id: true,
          name: true,
          slug: true,
          createdAt: true,
          updatedAt: true
        }
      })
    );
  });

  it("hides another tenant's organization from non-members", async () => {
    mocks.membershipFindUnique.mockResolvedValue(null);

    const response = await authenticatedRequest(
      `/api/v1/organizations/${organizationId}`,
      "other-user"
    );

    expect(response.status).toBe(404);
    expect(response.body.error.message).toBe("Organization not found.");
    expect(mocks.organizationFindFirst).not.toHaveBeenCalled();
  });

  it("allows a member to read only an organization they belong to", async () => {
    const organization = {
      id: organizationId,
      name: "Design Team",
      slug: "design-team-abcd1234",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z")
    };
    mocks.membershipFindUnique.mockResolvedValue({
      role: OrganizationRole.TEAM_MEMBER
    });
    mocks.organizationFindFirst.mockResolvedValue(organization);

    const response = await authenticatedRequest(
      `/api/v1/organizations/${organizationId}`
    );

    expect(response.status).toBe(200);
    expect(response.body.organization.id).toBe(organizationId);
    expect(mocks.organizationFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: organizationId,
          memberships: { some: { userId: ownerId } }
        }
      })
    );
  });

  it("returns safe member details scoped to the current organization", async () => {
    const members = [{
      userId: ownerId,
      role: OrganizationRole.ORGANIZATION_OWNER,
      user: { name: "Workspace Owner", email: "owner@example.test" }
    }];
    mocks.membershipFindMany.mockResolvedValue(members);

    const response = await authenticatedRequest(
      `/api/v1/organizations/${organizationId}/members`
    );

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ members });
    expect(mocks.membershipFindMany).toHaveBeenCalledWith({
      where: { organizationId },
      select: {
        userId: true,
        role: true,
        user: { select: { name: true, email: true } }
      },
      orderBy: { user: { name: "asc" } }
    });
  });

  it("does not allow a team member to update an organization", async () => {
    mocks.membershipFindUnique.mockResolvedValue({
      role: OrganizationRole.TEAM_MEMBER
    });

    const response = await request(app)
      .patch(`/api/v1/organizations/${organizationId}`)
      .set("Authorization", `Bearer ${bearerToken()}`)
      .send({ name: "Renamed organization" });

    expect(response.status).toBe(403);
    expect(mocks.organizationUpdateMany).not.toHaveBeenCalled();
  });

  it("rejects attempts to assign roles through organization updates", async () => {
    const response = await request(app)
      .patch(`/api/v1/organizations/${organizationId}`)
      .set("Authorization", `Bearer ${bearerToken()}`)
      .send({
        name: "Renamed organization",
        role: OrganizationRole.PROJECT_MANAGER
      });

    expect(response.status).toBe(400);
    expect(mocks.organizationUpdateMany).not.toHaveBeenCalled();
  });

  it("rechecks owner membership in the scoped update query", async () => {
    const updatedOrganization = {
      id: organizationId,
      name: "Renamed organization",
      slug: "organization-abcd1234",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-02T00:00:00.000Z")
    };
    mocks.organizationUpdateMany.mockResolvedValue({ count: 1 });
    mocks.organizationFindFirst.mockResolvedValue(updatedOrganization);

    const response = await request(app)
      .patch(`/api/v1/organizations/${organizationId}`)
      .set("Authorization", `Bearer ${bearerToken()}`)
      .send({ name: "Renamed organization" });

    expect(response.status).toBe(200);
    expect(response.body.organization.name).toBe("Renamed organization");
    expect(mocks.organizationUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: organizationId,
          memberships: {
            some: {
              userId: ownerId,
              role: OrganizationRole.ORGANIZATION_OWNER
            }
          }
        }
      })
    );
  });

  it("restricts the member directory to organization owners", async () => {
    mocks.membershipFindUnique.mockResolvedValue({
      role: OrganizationRole.TEAM_MEMBER
    });

    const response = await authenticatedRequest(
      `/api/v1/organizations/${organizationId}/members`
    );

    expect(response.status).toBe(403);
    expect(mocks.membershipFindMany).not.toHaveBeenCalled();
  });

  it("removes a non-owner and cleans up tenant-scoped memberships and task assignments", async () => {
    const memberUserId = "member-user";
    mocks.membershipFindUnique.mockResolvedValueOnce({
      role: OrganizationRole.ORGANIZATION_OWNER
    });
    mocks.membershipDeleteMany.mockResolvedValue({ count: 1 });

    const response = await request(app)
      .delete(`/api/v1/organizations/${organizationId}/members/${memberUserId}`)
      .set("Authorization", `Bearer ${bearerToken()}`);

    expect(response.status).toBe(204);
    expect(mocks.membershipDeleteMany).toHaveBeenCalledWith({
      where: {
        organizationId,
        userId: memberUserId,
        role: { not: OrganizationRole.ORGANIZATION_OWNER }
      }
    });
    expect(mocks.projectMembershipDeleteMany).toHaveBeenCalledWith({
      where: { userId: memberUserId, project: { organizationId } }
    });
    expect(mocks.teamMembershipDeleteMany).toHaveBeenCalledWith({
      where: { userId: memberUserId, team: { organizationId } }
    });
    expect(mocks.taskUpdateMany).toHaveBeenCalledWith({
      where: { assigneeId: memberUserId, project: { organizationId } },
      data: { assigneeId: null, version: { increment: 1 } }
    });
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: {
        organizationId,
        actorId: ownerId,
        action: "organization.member_removed",
        resourceType: "organization_membership",
        resourceId: memberUserId
      },
      select: { id: true }
    });
  });

  it("does not allow owners to remove themselves", async () => {
    mocks.membershipFindUnique.mockResolvedValue({
      role: OrganizationRole.ORGANIZATION_OWNER
    });

    const response = await request(app)
      .delete(`/api/v1/organizations/${organizationId}/members/${ownerId}`)
      .set("Authorization", `Bearer ${bearerToken()}`);

    expect(response.status).toBe(400);
    expect(mocks.membershipDeleteMany).not.toHaveBeenCalled();
  });

  it("does not allow an owner to remove another organization owner", async () => {
    mocks.membershipFindUnique
      .mockResolvedValueOnce({ role: OrganizationRole.ORGANIZATION_OWNER })
      .mockResolvedValueOnce({ role: OrganizationRole.ORGANIZATION_OWNER });

    const response = await request(app)
      .delete(`/api/v1/organizations/${organizationId}/members/other-owner`)
      .set("Authorization", `Bearer ${bearerToken()}`);

    expect(response.status).toBe(409);
    expect(mocks.membershipDeleteMany).toHaveBeenCalledOnce();
    expect(mocks.projectMembershipDeleteMany).not.toHaveBeenCalled();
  });

  it("restricts organization member removal to owners", async () => {
    mocks.membershipFindUnique.mockResolvedValue({
      role: OrganizationRole.TEAM_MEMBER
    });

    const response = await request(app)
      .delete(`/api/v1/organizations/${organizationId}/members/member-user`)
      .set("Authorization", `Bearer ${bearerToken()}`);

    expect(response.status).toBe(403);
    expect(mocks.membershipDeleteMany).not.toHaveBeenCalled();
  });

  it("returns not found if ownership changes before the update is applied", async () => {
    mocks.organizationUpdateMany.mockResolvedValue({ count: 0 });

    const response = await request(app)
      .patch(`/api/v1/organizations/${organizationId}`)
      .set("Authorization", `Bearer ${bearerToken()}`)
      .send({ name: "Renamed organization" });

    expect(response.status).toBe(404);
    expect(response.body.error.message).toBe("Organization not found.");
  });

  it("deletes only an organization owned by the authenticated user", async () => {
    mocks.organizationDeleteMany.mockResolvedValue({ count: 1 });

    const response = await request(app)
      .delete(`/api/v1/organizations/${organizationId}`)
      .set("Authorization", `Bearer ${bearerToken()}`);

    expect(response.status).toBe(204);
    expect(mocks.organizationDeleteMany).toHaveBeenCalledWith({
      where: {
        id: organizationId,
        memberships: {
          some: {
            userId: ownerId,
            role: OrganizationRole.ORGANIZATION_OWNER
          }
        }
      }
    });
  });

  it("requires authentication and validates organization input", async () => {
    const unauthorized = await request(app)
      .post("/api/v1/organizations")
      .send({ name: "New organization" });
    const invalid = await request(app)
      .post("/api/v1/organizations")
      .set("Authorization", `Bearer ${bearerToken()}`)
      .send({ name: "x", slug: "attacker-controlled" });

    expect(unauthorized.status).toBe(401);
    expect(invalid.status).toBe(400);
    expect(mocks.transactionOrganizationCreate).not.toHaveBeenCalled();
  });
});
