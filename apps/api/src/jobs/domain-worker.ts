import { Worker, type Job } from "bullmq";
import {
  NotificationType,
  OutboxStatus,
  ProjectMemberRole,
  TaskStatus,
  WorkflowAction,
  WorkflowExecutionStatus,
  WorkflowTrigger
} from "../generated/client.js";
import { randomUUID } from "node:crypto";
import { prisma } from "../db/prisma.js";
import type { DomainEvent, DomainQueueJob } from "./domain-queue.js";
import {
  domainEventSchema,
  domainQueueName,
  getDomainQueue,
  redisConnectionOptions
} from "./domain-queue.js";
import { workflowConditionsSchema } from "../modules/workflows/workflow.schemas.js";
import { attachmentStorageService } from "../modules/tasks/attachment-storage.service.js";

async function createNotifications(
  notifications: {
    organizationId: string;
    userId: string;
    type: NotificationType;
    title: string;
    body: string;
    metadata?: Record<string, string>;
    dedupeKey: string;
  }[]
) {
  if (notifications.length === 0) {
    return 0;
  }
  const taskNotifications = notifications.flatMap(({ metadata, organizationId, userId, dedupeKey }) =>
    metadata?.taskId ? [{ taskId: metadata.taskId, organizationId, userId, dedupeKey }] : []
  );
  // Outbox payloads and reminder scans can outlive project access. Recheck the
  // same task visibility used by the API before delivering any task disclosure.
  const permitted = new Set(taskNotifications.length ? (await prisma.$queryRaw<{ dedupeKey: string }[]>`
    SELECT candidate."dedupeKey"
    FROM jsonb_to_recordset(${JSON.stringify(taskNotifications)}::jsonb)
      AS candidate("taskId" text, "organizationId" text, "userId" text, "dedupeKey" text)
    JOIN "Task" task ON task.id = candidate."taskId"
    JOIN "Project" project ON project.id = task."projectId" AND project."organizationId" = candidate."organizationId"
    JOIN "OrganizationMembership" membership ON membership."organizationId" = project."organizationId"
      AND membership."userId" = candidate."userId"
    WHERE membership.role <> 'TEAM_MEMBER' OR (
      (task."assigneeId" = candidate."userId" OR task."createdById" = candidate."userId")
      AND EXISTS (SELECT 1 FROM "ProjectMembership" member
        WHERE member."projectId" = project.id AND member."userId" = candidate."userId")
    )
  `).map(row => row.dedupeKey) : []);
  const visible = notifications.filter(notification => !notification.metadata?.taskId || permitted.has(notification.dedupeKey));
  if (!visible.length) return 0;
  const result = await prisma.notification.createMany({
    data: visible,
    skipDuplicates: true
  });
  return result.count;
}

async function processDueReminderScan() {
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  let cursor: { id: string } | undefined;
  while (true) {
    const tasks = await prisma.task.findMany({
      where: {
        assigneeId: { not: null },
        dueAt: { gte: now, lte: tomorrow },
        status: { not: TaskStatus.DONE }
      },
      select: {
        id: true,
        title: true,
        dueAt: true,
        assigneeId: true,
        project: { select: { organizationId: true } }
      },
      orderBy: { id: "asc" },
      take: 500,
      ...(cursor ? { cursor, skip: 1 } : {})
    });
    if (tasks.length === 0) {
      return;
    }

    await createNotifications(tasks.flatMap((task) => {
      if (!task.assigneeId || !task.dueAt) {
        return [];
      }
      const dateKey = task.dueAt.toISOString().slice(0, 10);
      return [{
        organizationId: task.project.organizationId,
        userId: task.assigneeId,
        type: NotificationType.DUE_DATE_REMINDER,
        title: "Task due soon",
        body: task.title,
        metadata: { taskId: task.id },
        dedupeKey: `due-${task.id}-${dateKey}`
      }];
    }));
    if (tasks.length < 500) {
      return;
    }
    const lastTask = tasks[tasks.length - 1];
    if (!lastTask) {
      return;
    }
    cursor = { id: lastTask.id };
  }
}

type WorkflowEvent = Extract<
  DomainEvent,
  { type: "task.created" | "task.status_changed" | "milestone.completed" }
>;

async function runWorkflowRules(event: WorkflowEvent) {
  const trigger = event.type === "task.created"
    ? WorkflowTrigger.TASK_CREATED
    : event.type === "task.status_changed"
      ? WorkflowTrigger.TASK_STATUS_CHANGED
      : WorkflowTrigger.MILESTONE_COMPLETED;
  const rules = await prisma.workflowRule.findMany({
    where: { organizationId: event.organizationId, enabled: true, trigger },
    select: {
      id: true,
      name: true,
      conditions: true,
      action: true,
      actionConfig: true
    }
  });

  for (const rule of rules) {
    const conditions = workflowConditionsSchema.safeParse(rule.conditions ?? {});
    if (!conditions.success) {
      throw new Error(`Workflow rule ${rule.id} contains invalid conditions.`);
    }
    if (
      event.type !== "milestone.completed" &&
      ((conditions.data.status && conditions.data.status !== event.task.status) ||
        (conditions.data.priority && conditions.data.priority !== event.task.priority))
    ) {
      continue;
    }
    if (event.type === "milestone.completed" && (conditions.data.status || conditions.data.priority)) {
      continue;
    }

    const execution = await prisma.workflowExecution.upsert({
      where: { ruleId_eventKey: { ruleId: rule.id, eventKey: event.eventKey } },
      create: {
        ruleId: rule.id,
        eventKey: event.eventKey,
        triggeredById: event.actorId,
        status: WorkflowExecutionStatus.PENDING
      },
      update: { status: WorkflowExecutionStatus.PENDING, error: null }
    });
    if (execution.status === WorkflowExecutionStatus.SUCCEEDED) {
      continue;
    }

    try {
      let recipientIds: string[] = [];
      if (rule.action === WorkflowAction.NOTIFY_ASSIGNEE &&
        event.type !== "milestone.completed" &&
        event.task.assigneeId) {
        recipientIds = [event.task.assigneeId];
      } else if (
        event.type === "milestone.completed" ||
        rule.action === WorkflowAction.NOTIFY_PROJECT_MANAGERS
      ) {
        const managers = await prisma.projectMembership.findMany({
          where: { projectId: event.projectId, role: ProjectMemberRole.PROJECT_MANAGER },
          select: { userId: true }
        });
        recipientIds = managers.map((manager) => manager.userId);
      }

      const actionConfig =
        typeof rule.actionConfig === "object" && rule.actionConfig !== null && "message" in rule.actionConfig
          ? rule.actionConfig.message
          : null;
      const eventTitle = event.type === "milestone.completed"
        ? event.milestoneTitle
        : event.task.title;
      const body = typeof actionConfig === "string" ? actionConfig : eventTitle;
      const notificationCount = await createNotifications(
        recipientIds
          .filter((userId) => userId !== event.actorId)
          .map((userId) => ({
            organizationId: event.organizationId,
            userId,
            type: NotificationType.WORKFLOW,
            title: rule.name,
            body,
            metadata: {
              ...(event.type === "milestone.completed"
                ? { milestoneId: event.milestoneId }
                : { taskId: event.taskId }),
              workflowId: rule.id
            },
            dedupeKey: `workflow-${execution.id}-${userId}`
          }))
      );
      await prisma.workflowExecution.update({
        where: { id: execution.id },
        data: {
          status: WorkflowExecutionStatus.SUCCEEDED,
          result: { notificationCount },
          error: null,
          completedAt: new Date()
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 1000) : "Unknown workflow error.";
      await prisma.workflowExecution.update({
        where: { id: execution.id },
        data: {
          status: WorkflowExecutionStatus.FAILED,
          error: message,
          completedAt: new Date()
        }
      });
      throw error;
    }
  }
}

async function processDomainEvent(event: DomainEvent) {
  if (event.type === "due_reminder.scan") {
    await processDueReminderScan();
    return;
  }

  if (event.type === "invitation.created") {
    const user = await prisma.user.findUnique({
      where: { email: event.email },
      select: { id: true }
    });
    if (user) {
      await createNotifications([{
        organizationId: event.organizationId,
        userId: user.id,
        type: NotificationType.INVITATION,
        title: "Organization invitation",
        body: `You have been invited as ${event.role}.`,
        metadata: { invitationId: event.invitationId },
        dedupeKey: `invitation-${event.invitationId}`
      }]);
    }
    return;
  }

  if (event.type === "project.updated") {
    const members = await prisma.organizationMembership.findMany({
      where: { organizationId: event.organizationId, userId: { not: event.actorId } },
      select: { userId: true }
    });
    await createNotifications(members.map(({ userId }) => ({
      organizationId: event.organizationId,
      userId,
      type: NotificationType.PROJECT_UPDATED,
      title: "Project updated",
      body: event.projectName,
      metadata: { projectId: event.projectId },
      dedupeKey: `project-update-${event.eventKey}-${userId}`
    })));
    return;
  }

  if (event.type === "milestone.completed") {
    await runWorkflowRules(event);
    return;
  }

  if (event.task.assigneeId && event.task.assigneeId !== event.actorId) {
    await createNotifications([{
      organizationId: event.organizationId,
      userId: event.task.assigneeId,
      type: NotificationType.TASK_ASSIGNED,
      title: event.type === "task.created" ? "Task assigned to you" : "Task updated",
      body: event.task.title,
      metadata: { taskId: event.taskId, projectId: event.projectId },
      dedupeKey: `task-${event.eventKey}-${event.task.assigneeId}`
    }]);
  }
  if (event.type !== "task.updated") {
    await runWorkflowRules(event);
  }
}

export async function processOutbox() {
  const now = new Date();
  const leaseExpiredBefore = new Date(now.getTime() - 60_000);
  const pendingEvents = await prisma.domainEventOutbox.findMany({
    where: {
      OR: [
        { status: OutboxStatus.PENDING, availableAt: { lte: now } },
        { status: OutboxStatus.PROCESSING, claimedAt: { lt: leaseExpiredBefore } }
      ]
    },
    select: { id: true },
    orderBy: { createdAt: "asc" },
    take: 50
  });

  for (const { id } of pendingEvents) {
    const claimToken = randomUUID();
    const claim = await prisma.domainEventOutbox.updateMany({
      where: {
        id,
        OR: [
          { status: OutboxStatus.PENDING, availableAt: { lte: now } },
          { status: OutboxStatus.PROCESSING, claimedAt: { lt: leaseExpiredBefore } }
        ]
      },
      data: {
        status: OutboxStatus.PROCESSING,
        claimedAt: now,
        claimToken,
        attempts: { increment: 1 }
      }
    });
    if (claim.count === 0) {
      continue;
    }

    const claimedEvent = await prisma.domainEventOutbox.findUnique({
      where: { id },
      select: { payload: true, attempts: true, claimToken: true }
    });
    if (!claimedEvent || claimedEvent.claimToken !== claimToken) {
      continue;
    }

    try {
      const event = domainEventSchema.parse(claimedEvent.payload);
      await processDomainEvent(event);
      await prisma.domainEventOutbox.updateMany({
        where: { id, claimToken },
        data: {
          status: OutboxStatus.COMPLETED,
          processedAt: new Date(),
          claimedAt: null,
          claimToken: null,
          lastError: null
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 1000) : "Unknown event processing error.";
      const failedPermanently = claimedEvent.attempts >= 5;
      const retryDelay = Math.min(60 * 60 * 1000, 1000 * (2 ** (claimedEvent.attempts - 1)));
      await prisma.domainEventOutbox.updateMany({
        where: { id, claimToken },
        data: {
          status: failedPermanently ? OutboxStatus.FAILED : OutboxStatus.PENDING,
          availableAt: failedPermanently ? now : new Date(now.getTime() + retryDelay),
          claimedAt: null,
          claimToken: null,
          lastError: message
        }
      });
      console.error(`Outbox event ${id} failed.`, error);
    }
  }
}

async function cleanupOrphanedAttachmentFiles() {
  const storageKeys = await attachmentStorageService.listStorageKeys();
  for (let offset = 0; offset < storageKeys.length; offset += 500) {
    const batch = storageKeys.slice(offset, offset + 500);
    const attachments = await prisma.attachment.findMany({
      where: { storageKey: { in: batch } },
      select: { storageKey: true }
    });
    const activeKeys = new Set(attachments.map(({ storageKey }) => storageKey));
    for (const storageKey of batch) {
      if (!activeKeys.has(storageKey)) {
        await attachmentStorageService.remove(storageKey);
      }
    }
  }
}

export async function startDomainWorker() {
  const queue = getDomainQueue();
  await queue.upsertJobScheduler(
    "due-reminder-hourly",
    { pattern: "0 * * * *" },
    { name: "due_reminder.scan", data: { type: "due_reminder.scan" } }
  );
  await queue.upsertJobScheduler(
    "outbox-dispatch",
    { every: 15_000 },
    { name: "outbox.dispatch", data: { type: "outbox.dispatch" } }
  );
  await queue.upsertJobScheduler(
    "attachment-cleanup-daily",
    { pattern: "30 3 * * *" },
    { name: "attachment.cleanup", data: { type: "attachment.cleanup" } }
  );
  const worker = new Worker<DomainQueueJob>(
    domainQueueName,
    async (job: Job<DomainQueueJob>) => {
      if (job.data.type === "outbox.dispatch") {
        await processOutbox();
        return;
      }
      if (job.data.type === "attachment.cleanup") {
        await cleanupOrphanedAttachmentFiles();
        return;
      }
      await processDomainEvent(job.data);
    },
    { connection: redisConnectionOptions(), concurrency: 5 }
  );
  worker.on("failed", (job, error) => {
    console.error(`Background job ${job?.id ?? "unknown"} failed.`, error);
  });
  worker.on("error", (error) => {
    console.error("Background worker error.", error);
  });
  return worker;
}
