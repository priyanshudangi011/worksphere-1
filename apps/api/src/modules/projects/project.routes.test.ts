import { activeTestSession, testAccessToken } from "../../test/auth-fixtures.js";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";
import { OrganizationRole } from "../../generated/client.js";

const mocks = vi.hoisted(() => ({
  membershipFindUnique: vi.fn(),
  projectFindFirst: vi.fn(),
  projectMemberFindMany: vi.fn()
}));

vi.mock("../../db/prisma.js", () => ({
  prisma: {
    authSession: activeTestSession,
    organizationMembership: { findUnique: mocks.membershipFindUnique },
    project: { findFirst: mocks.projectFindFirst },
    projectMembership: { findMany: mocks.projectMemberFindMany }
  }
}));

const secret = "worksphere-project-members-test-secret-at-least-32";
const organizationId = "project-members-org";
const projectId = "project-members-project";
const userId = "project-manager";
const membersPath = `/api/v1/organizations/${organizationId}/projects/${projectId}/members`;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("JWT_SECRET", secret);
  mocks.membershipFindUnique.mockResolvedValue({
    role: OrganizationRole.PROJECT_MANAGER
  });
  mocks.projectFindFirst.mockResolvedValue({ id: projectId });
});

function getMembers(role = OrganizationRole.PROJECT_MANAGER) {
  mocks.membershipFindUnique.mockResolvedValue({ role });
  const token = testAccessToken(secret, userId);
  return request(app).get(membersPath).set("Authorization", `Bearer ${token}`);
}

describe("project member directory", () => {
  it("returns project members scoped to the current organization for managers", async () => {
    const members = [{
      userId: "member-1",
      role: "MEMBER",
      user: { name: "Project Member", email: "member@example.test" }
    }];
    mocks.projectMemberFindMany.mockResolvedValue(members);

    const response = await getMembers();

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ members });
    expect(mocks.projectMemberFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { projectId, project: { organizationId } }
      })
    );
  });

  it("does not expose project members to team members", async () => {
    const response = await getMembers(OrganizationRole.TEAM_MEMBER);

    expect(response.status).toBe(403);
    expect(mocks.projectMemberFindMany).not.toHaveBeenCalled();
  });
});
