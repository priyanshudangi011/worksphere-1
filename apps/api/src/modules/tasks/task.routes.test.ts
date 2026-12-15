import { activeTestSession, testAccessToken } from "../../test/auth-fixtures.js";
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
  getTask: vi.fn(),
  createComment: vi.fn(),
  createAttachmentMetadata: vi.fn(),
  getAttachment: vi.fn(),
  findAttachmentToDelete: vi.fn(),
  deleteAttachment: vi.fn(),
  saveFile: vi.fn(),
  readFile: vi.fn(),
  removeFile: vi.fn(),
  auditRecord: vi.fn(),
  enqueueDomainEvent: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("../../db/prisma.js", () => ({
  prisma: {
    authSession: activeTestSession,
    organizationMembership: { findUnique: mocks.membershipFindUnique },
    project: { findFirst: mocks.projectFindFirst },
    projectMembership: { findUnique: mocks.projectMembershipFindUnique },
    task: { findFirst: mocks.taskFindFirst },
    $transaction: mocks.transaction
  }
}));

vi.mock("./task.service.js", async (importOriginal) => ({
  taskService: {
    ...(await importOriginal<typeof import("./task.service.js")>()).taskService,
    updateStatus: mocks.updateStatus,
    get: mocks.getTask,
    createComment: mocks.createComment,
    createAttachmentMetadata: mocks.createAttachmentMetadata,
    getAttachment: mocks.getAttachment
  }
}));

vi.mock("./attachment-storage.service.js", () => ({
  attachmentStorageService: { save: mocks.saveFile, read: mocks.readFile, remove: mocks.removeFile }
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
const taskPath = `/api/v1/organizations/${organizationId}/projects/${projectId}/tasks/${taskId}`;
const statusPath = `${taskPath}/status`;
const attachmentPath = `${taskPath}/attachments/attachment-1`;
const attachment = { id: "attachment-1", storageKey: "fixture", originalName: "note.txt", mimeType: "text/plain", sizeBytes: 4, uploadedById: userId };
const transactionClient = {
  attachment: { findFirst: mocks.findAttachmentToDelete, deleteMany: mocks.deleteAttachment }
};
const mutations = [
  { name: "change status", send: () => request(app).patch(statusPath).send({ status: "DONE", version: 1 }), success: 200 },
  { name: "add comment", send: () => request(app).post(`${taskPath}/comments`).send({ body: "Looks good" }), success: 201 },
  { name: "create attachment metadata", send: () => request(app).post(`${taskPath}/attachments/metadata`)
    .send({ originalName: "note.txt", mimeType: "text/plain", sizeBytes: 4 }), success: 201 },
  { name: "upload attachment", send: () => request(app).put(`${attachmentPath}/content`).type("text").send(Buffer.from("note")), success: 204 },
  { name: "delete attachment", send: () => request(app).delete(attachmentPath), success: 204 }
];
const before = {
  id: taskId,
  projectId,
  title: "Review proposal",
  description: null,
  status: "TODO",
  priority: "HIGH",
  assigneeId: userId,
  createdById: userId,
  parentId: null,
  dueAt: null,
  createdAt: new Date("2026-03-01T09:00:00.000Z"),
  updatedAt: new Date("2026-03-01T09:00:00.000Z"),
  version: 1
};

function bearerToken() {
  return testAccessToken(secret, userId);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("JWT_SECRET", secret);
  mocks.membershipFindUnique.mockResolvedValue({ role: OrganizationRole.TEAM_MEMBER });
  mocks.projectFindFirst.mockResolvedValue({ id: projectId });
  mocks.projectMembershipFindUnique.mockResolvedValue({ userId });
  mocks.taskFindFirst.mockResolvedValue({ id: taskId });
  mocks.updateStatus.mockResolvedValue({
    before,
    after: { ...before, status: "DONE", version: 2, updatedAt: new Date("2026-03-01T10:00:00.000Z") }
  });
  mocks.getTask.mockResolvedValue(before);
  mocks.createComment.mockResolvedValue({ id: "comment-1", body: "Looks good" });
  mocks.createAttachmentMetadata.mockResolvedValue(attachment);
  mocks.getAttachment.mockResolvedValue(attachment);
  mocks.findAttachmentToDelete.mockResolvedValue({ storageKey: attachment.storageKey });
  mocks.deleteAttachment.mockResolvedValue({ count: 1 });
  mocks.readFile.mockResolvedValue(Buffer.from("note"));
  mocks.auditRecord.mockResolvedValue(undefined);
  mocks.enqueueDomainEvent.mockResolvedValue({});
  mocks.transaction.mockImplementation((callback) => callback(transactionClient));
});

function expectNoMutation() {
  for (const effect of [
    mocks.transaction, mocks.updateStatus, mocks.createComment, mocks.createAttachmentMetadata,
    mocks.deleteAttachment, mocks.auditRecord, mocks.enqueueDomainEvent, mocks.saveFile, mocks.removeFile
  ]) {
    expect(effect).not.toHaveBeenCalled();
  }
}

describe("task mutation role permissions", () => {
  it.each(mutations)("denies an Auditor attempting to $name without side effects", async ({ send }) => {
    mocks.membershipFindUnique.mockResolvedValue({ role: OrganizationRole.AUDITOR });

    const response = await send().set("Authorization", `Bearer ${bearerToken()}`);

    expect(response.status).toBe(403);
    expect(mocks.taskFindFirst).toHaveBeenCalledOnce();
    expectNoMutation();
  });

  it.each(mutations)("hides a foreign-tenant project before an Auditor can $name", async ({ send }) => {
    mocks.membershipFindUnique.mockResolvedValue({ role: OrganizationRole.AUDITOR });
    mocks.projectFindFirst.mockResolvedValue(null);

    const response = await send().set("Authorization", `Bearer ${bearerToken()}`);

    expect(response.status).toBe(404);
    expect(mocks.projectFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: projectId, organizationId } })
    );
    expect(mocks.taskFindFirst).not.toHaveBeenCalled();
    expectNoMutation();
  });

  it("keeps a missing or out-of-scope task hidden from an Auditor", async () => {
    mocks.membershipFindUnique.mockResolvedValue({ role: OrganizationRole.AUDITOR });
    mocks.taskFindFirst.mockResolvedValue(null);
    const response = await mutations[0].send().set("Authorization", `Bearer ${bearerToken()}`);
    expect(response.status).toBe(404);
    expect(mocks.taskFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: taskId, projectId, project: { organizationId } } })
    );
    expectNoMutation();
  });

  it.each([OrganizationRole.ORGANIZATION_OWNER, OrganizationRole.PROJECT_MANAGER, OrganizationRole.TEAM_MEMBER])(
    "preserves authorized task writes for %s", async role => {
      mocks.membershipFindUnique.mockResolvedValue({ role });
      for (const { send, success } of mutations) {
        const response = await send().set("Authorization", `Bearer ${bearerToken()}`);
        expect(response.status).toBe(success);
      }
      expect(mocks.findAttachmentToDelete).toHaveBeenCalledWith({
        where: { id: attachment.id, taskId, task: { projectId, project: { organizationId } },
          ...(role === OrganizationRole.TEAM_MEMBER ? { uploadedById: userId } : {}) },
        select: { storageKey: true }
      });
    }
  );

  it("keeps an attachment owned by someone else hidden from a team member attempting deletion", async () => {
    mocks.findAttachmentToDelete.mockResolvedValue(null);
    const response = await request(app).delete(attachmentPath).set("Authorization", `Bearer ${bearerToken()}`);
    expect(response.status).toBe(404);
    expect(mocks.deleteAttachment).not.toHaveBeenCalled();
    expect(mocks.removeFile).not.toHaveBeenCalled();
    expect(mocks.auditRecord).not.toHaveBeenCalled();
  });

  it("allows an Auditor to read an authorized task and download its attachment", async () => {
    mocks.membershipFindUnique.mockResolvedValue({ role: OrganizationRole.AUDITOR });
    const task = await request(app).get(taskPath).set("Authorization", `Bearer ${bearerToken()}`);
    const file = await request(app).get(`${attachmentPath}/content`).set("Authorization", `Bearer ${bearerToken()}`);
    expect(task.status).toBe(200);
    expect(file.status).toBe(200);
    expect(mocks.readFile).toHaveBeenCalledWith(attachment.storageKey);
    expectNoMutation();
  });

  it.each([OrganizationRole.ORGANIZATION_OWNER, OrganizationRole.PROJECT_MANAGER, OrganizationRole.TEAM_MEMBER])(
    "denies initial attachment content from a non-uploader with role %s", async role => {
      mocks.membershipFindUnique.mockResolvedValue({ role });
      mocks.getAttachment.mockResolvedValue({ ...attachment, uploadedById: "different-user" });
      const response = await mutations[3].send().set("Authorization", `Bearer ${bearerToken()}`);
      expect(response.status).toBe(403);
      expectNoMutation();
    }
  );

  it("allows the uploader to retry after a failed content write", async () => {
    mocks.saveFile.mockRejectedValueOnce(new Error("Temporary storage failure"));
    const first = await mutations[3].send().set("Authorization", `Bearer ${bearerToken()}`);
    const retry = await mutations[3].send().set("Authorization", `Bearer ${bearerToken()}`);
    expect(first.status).toBe(500);
    expect(retry.status).toBe(204);
    expect(mocks.saveFile).toHaveBeenNthCalledWith(1, attachment.storageKey, Buffer.from("note"));
    expect(mocks.saveFile).toHaveBeenNthCalledWith(2, attachment.storageKey, Buffer.from("note"));
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.auditRecord).not.toHaveBeenCalled();
    expect(mocks.enqueueDomainEvent).not.toHaveBeenCalled();
  });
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
      .send({ status: "DONE", version: 1 });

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
      .send({ status: "DONE", version: 1 });

    expect(response.status).toBe(200);
    expect(response.body.task.version).toBe(2);
    expect(mocks.updateStatus).toHaveBeenCalledWith(
      organizationId,
      projectId,
      taskId,
      userId,
      OrganizationRole.TEAM_MEMBER,
      { status: "DONE", version: 1 },
      transactionClient
    );
    expect(mocks.auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "task.status_changed",
        resourceId: taskId,
        metadata: expect.objectContaining({
          before: expect.objectContaining({ status: "TODO", version: 1 }),
          after: expect.objectContaining({ status: "DONE", version: 2 })
        })
      }),
      transactionClient
    );
    expect(mocks.enqueueDomainEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "task.status_changed",
        eventKey: `task-status-${taskId}-v2`,
        organizationId,
        projectId,
        taskId,
        actorId: userId,
        task: expect.objectContaining({ status: "DONE" })
      }),
      transactionClient
    );
  });

  it("rejects a status update without a version", async () => {
    const response = await request(app)
      .patch(statusPath)
      .set("Authorization", `Bearer ${bearerToken()}`)
      .send({ status: "DONE" });

    expect(response.status).toBe(400);
    expect(mocks.updateStatus).not.toHaveBeenCalled();
  });
});
