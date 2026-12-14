import { activeTestSession, testAccessToken } from "../../test/auth-fixtures.js";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";
import { OrganizationRole } from "../../generated/client.js";

const mocks = vi.hoisted(() => ({
  membershipFindUnique: vi.fn(),
  workflowCreate: vi.fn(),
  workflowFindMany: vi.fn(),
  executionFindMany: vi.fn()
}));

vi.mock("../../db/prisma.js", () => ({
  prisma: {
    authSession: activeTestSession,
    organizationMembership: { findUnique: mocks.membershipFindUnique },
    workflowRule: {
      create: mocks.workflowCreate,
      findMany: mocks.workflowFindMany
    },
    workflowExecution: { findMany: mocks.executionFindMany }
  }
}));

const secret = "worksphere-workflow-test-secret-at-least-32";
const organizationId = "workflow-org";
const userId = "workflow-owner";
const workflowPath = `/api/v1/organizations/${organizationId}/workflows`;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("JWT_SECRET", secret);
  mocks.membershipFindUnique.mockResolvedValue({
    role: OrganizationRole.ORGANIZATION_OWNER
  });
});

function postWorkflow(body: object, role = OrganizationRole.ORGANIZATION_OWNER) {
  mocks.membershipFindUnique.mockResolvedValue({ role });
  const token = testAccessToken(secret, userId);
  return request(app).post(workflowPath).set("Authorization", `Bearer ${token}`).send(body);
}

describe("workflow rule API", () => {
  it("allows project managers to view organization workflows", async () => {
    mocks.membershipFindUnique.mockResolvedValue({
      role: OrganizationRole.PROJECT_MANAGER
    });
    mocks.workflowFindMany.mockResolvedValue([]);
    const token = testAccessToken(secret, userId);

    const response = await request(app)
      .get(workflowPath)
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ workflows: [] });
    expect(mocks.workflowFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId } })
    );
  });

  it("keeps workflow execution details restricted to organization owners", async () => {
    mocks.membershipFindUnique.mockResolvedValue({
      role: OrganizationRole.PROJECT_MANAGER
    });
    const token = testAccessToken(secret, userId);

    const response = await request(app)
      .get(`${workflowPath}/workflow-1/executions`)
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(mocks.executionFindMany).not.toHaveBeenCalled();
  });

  it("rejects arbitrary executable workflow actions", async () => {
    const response = await postWorkflow({
      name: "Run script",
      trigger: "TASK_CREATED",
      action: "RUN_CODE",
      actionConfig: { code: "process.env" }
    });

    expect(response.status).toBe(400);
    expect(mocks.workflowCreate).not.toHaveBeenCalled();
  });

  it("restricts workflow administration to organization owners", async () => {
    const response = await postWorkflow({
      name: "Notify assignee",
      trigger: "TASK_CREATED",
      action: "NOTIFY_ASSIGNEE"
    }, OrganizationRole.PROJECT_MANAGER);

    expect(response.status).toBe(403);
    expect(mocks.workflowCreate).not.toHaveBeenCalled();
  });
});
