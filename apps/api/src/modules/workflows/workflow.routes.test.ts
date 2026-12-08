import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";
import { OrganizationRole } from "../../generated/client.js";

const mocks = vi.hoisted(() => ({
  membershipFindUnique: vi.fn(),
  workflowCreate: vi.fn()
}));

vi.mock("../../db/prisma.js", () => ({
  prisma: {
    organizationMembership: { findUnique: mocks.membershipFindUnique },
    workflowRule: { create: mocks.workflowCreate }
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
  const token = jwt.sign({}, secret, { subject: userId, expiresIn: "15m" });
  return request(app).post(workflowPath).set("Authorization", `Bearer ${token}`).send(body);
}

describe("workflow rule API", () => {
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
