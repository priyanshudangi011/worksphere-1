import { beforeEach, describe, expect, it, vi } from "vitest";
import { enqueueDomainEvent } from "./domain-queue.js";

const mocks = vi.hoisted(() => ({
  outboxUpsert: vi.fn()
}));

vi.mock("../db/prisma.js", () => ({
  prisma: {
    domainEventOutbox: { upsert: mocks.outboxUpsert }
  }
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.outboxUpsert.mockResolvedValue({});
});

describe("domain event outbox", () => {
  it("persists tenant-scoped events idempotently without requiring Redis", async () => {
    const event = {
      type: "task.created" as const,
      eventKey: "task-created-1",
      organizationId: "org-1",
      actorId: "user-1",
      projectId: "project-1",
      taskId: "task-1",
      task: {
        title: "Review plan",
        status: "TODO",
        priority: "HIGH",
        assigneeId: "user-2"
      }
    };

    await enqueueDomainEvent(event);

    expect(mocks.outboxUpsert).toHaveBeenCalledWith({
      where: { eventKey: event.eventKey },
      create: {
        eventKey: event.eventKey,
        eventType: event.type,
        payload: event
      },
      update: {}
    });
  });
});
