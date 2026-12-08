import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";
import { OrganizationRole } from "../../generated/client.js";

const mocks = vi.hoisted(() => ({
  membershipFindUnique: vi.fn(),
  projectFindFirst: vi.fn(),
  projectMembershipFindUnique: vi.fn(),
  taskFindFirst: vi.fn(),
  updateStatus: vi.fn(),
  auditRecord: vi.fn(),
  enqueueDomainEvent: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("../../db/prisma.js", () => ({
  prisma: {
    organizationMembership: { findUnique: mocks.membershipFindUnique },
    project: { findFirst: mocks.projectFindFirst },
    projectMembership: { findUnique: mocks.projectMembershipFindUnique },
    task: { findFirst: mocks.taskFindFirst },
    $transaction: mocks.transaction
  }
}));

vi.mock("./task.service.js", () => ({
  taskService: { updateStatus: mocks.updateStatus }
}));

vi.mock("../audit/audit.service.js", () => ({
  auditService: { record: mocks.auditRecord }
}));

vi.mock("../../jobs/domain-queue.js", () => ({
  enqueueDomainEvent: mocks.enqueueDomainEvent
}));

const secret = "worksphere-task-test-secret-at-least-32-characters";
const organizationId = "task-org";
const projectId = "task-project";
const taskId = "task-1";
const userId = "member-1";
const statusPath = `/api/v1/organizations/${organizationId}/projects/${projectId}/tasks/${taskId}/status`;
const transactionClient = {};

function bearerToken() {
  return jwt.sign({}, secret, { subject: userId, expiresIn: "15m" });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("JWT_SECRET", secret);
  mocks.membershipFindUnique.mockResolvedValue({ role: OrganizationRole.TEAM_MEMBER });
  mocks.projectFindFirst.mockResolvedValue({ id: projectId });
  mocks.projectMembershipFindUnique.mockResolvedValue({ userId });
  mocks.taskFindFirst.mockResolvedValue({ id: taskId });
  mocks.updateStatus.mockResolvedValue({
    id: taskId,
    title: "Review proposal",
    status: "DONE",
    priority: "HIGH",
    assigneeId: userId,
    updatedAt: new Date("2026-03-01T10:00:00.000Z")
  });
  mocks.auditRecord.mockResolvedValue(undefined);
  mocks.enqueueDomainEvent.mockResolvedValue({});
  mocks.transaction.mockImplementation((callback) => callback(transactionClient));
});

describe("tenant-scoped task API", () => {
  it("hides projects outside a team member's project membership", async () => {
    mocks.projectMembershipFindUnique.mockResolvedValue(null);

    const response = await request(app)
      .get(`/api/v1/organizations/${organizationId}/projects/${projectId}/tasks`)
      .set("Authorization", `Bearer ${bearerToken()}`);

    expect(response.status).toBe(404);
    expect(mocks.taskFindFirst).not.toHaveBeenCalled();
    expect(mocks.updateStatus).not.toHaveBeenCalled();
  });

  it("limits team-member task changes to tasks they are assigned to or created", async () => {
    mocks.taskFindFirst.mockResolvedValue(null);

    const response = await request(app)
      .patch(statusPath)
      .set("Authorization", `Bearer ${bearerToken()}`)
      .send({ status: "DONE" });

    expect(response.status).toBe(404);
    expect(mocks.taskFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: taskId,
          projectId,
          project: { organizationId },
          OR: [{ assigneeId: userId }, { createdById: userId }]
        })
      })
    );
    expect(mocks.updateStatus).not.toHaveBeenCalled();
  });

  it("records status changes and queues tenant-scoped workflow events", async () => {
    const response = await request(app)
      .patch(statusPath)
      .set("Authorization", `Bearer ${bearerToken()}`)
      .send({ status: "DONE" });

    expect(response.status).toBe(200);
    expect(mocks.updateStatus).toHaveBeenCalledWith(
      organizationId,
      projectId,
      taskId,
      userId,
      OrganizationRole.TEAM_MEMBER,
      { status: "DONE" },
      transactionClient
    );
    expect(mocks.auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "task.status_changed",
        resourceId: taskId
      }),
      transactionClient
    );
    expect(mocks.enqueueDomainEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "task.status_changed",
        organizationId,
        projectId,
        taskId,
        actorId: userId,
        task: expect.objectContaining({ status: "DONE" })
      }),
      transactionClient
    );
  });
});
