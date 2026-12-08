import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  auditRecord: vi.fn(),
  enqueueDomainEvent: vi.fn()
}));

vi.mock("../../db/prisma.js", () => ({
  prisma: { $transaction: mocks.transaction }
}));

vi.mock("./audit.service.js", () => ({
  auditService: { record: mocks.auditRecord }
}));

vi.mock("../../jobs/domain-queue.js", () => ({
  enqueueDomainEvent: mocks.enqueueDomainEvent
}));

import { auditedMutation } from "./audited-mutation.js";

const transactionClient = {};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation((operation) => operation(transactionClient));
  mocks.auditRecord.mockResolvedValue(undefined);
  mocks.enqueueDomainEvent.mockResolvedValue(undefined);
});

describe("audited mutations", () => {
  it("uses the same transaction for the mutation, audit record, and outbox event", async () => {
    const result = await auditedMutation(
      async (transaction) => {
        expect(transaction).toBe(transactionClient);
        return { id: "task-1" };
      },
      ({ id }) => ({
        organizationId: "org-1",
        actorId: "user-1",
        action: "task.created",
        resourceType: "task",
        resourceId: id
      }),
      ({ id }) => ({
        type: "task.created",
        eventKey: `task-created-${id}`,
        organizationId: "org-1",
        actorId: "user-1",
        projectId: "project-1",
        taskId: id,
        task: {
          title: "Test task",
          status: "TODO",
          priority: "MEDIUM",
          assigneeId: null
        }
      })
    );

    expect(result.id).toBe("task-1");
    expect(mocks.auditRecord).toHaveBeenCalledWith(
      expect.objectContaining({ resourceId: "task-1" }),
      transactionClient
    );
    expect(mocks.enqueueDomainEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventKey: "task-created-task-1" }),
      transactionClient
    );
  });

  it("propagates audit failures so the database transaction can roll back", async () => {
    const failure = new Error("audit write failed");
    mocks.auditRecord.mockRejectedValue(failure);

    await expect(auditedMutation(
      async () => ({ id: "task-1" }),
      ({ id }) => ({
        organizationId: "org-1",
        actorId: "user-1",
        action: "task.created",
        resourceType: "task",
        resourceId: id
      })
    )).rejects.toBe(failure);

    expect(mocks.enqueueDomainEvent).not.toHaveBeenCalled();
  });
});
