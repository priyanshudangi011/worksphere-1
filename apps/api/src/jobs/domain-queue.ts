import { Queue } from "bullmq";
import { z } from "zod";
import type { Prisma } from "../generated/client.js";
import { prisma } from "../db/prisma.js";

type TaskEventPayload = {
  eventKey: string;
  organizationId: string;
  actorId: string;
  projectId: string;
  taskId: string;
  task: {
    title: string;
    status: string;
    priority: string;
    assigneeId: string | null;
  };
};

export type DomainEvent =
  | ({ type: "task.created" } & TaskEventPayload)
  | ({ type: "task.status_changed" } & TaskEventPayload)
  | ({ type: "task.updated" } & TaskEventPayload)
  | {
      type: "project.updated";
      eventKey: string;
      organizationId: string;
      actorId: string;
      projectId: string;
      projectName: string;
    }
  | {
      type: "invitation.created";
      eventKey: string;
      organizationId: string;
      actorId: string;
      invitationId: string;
      email: string;
      role: string;
    }
  | {
      type: "milestone.completed";
      eventKey: string;
      organizationId: string;
      actorId: string;
      projectId: string;
      milestoneId: string;
      milestoneTitle: string;
    }
  | { type: "due_reminder.scan" };

export type DomainQueueJob =
  | DomainEvent
  | { type: "outbox.dispatch" }
  | { type: "attachment.cleanup" };

export const domainEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("task.created"),
    eventKey: z.string(),
    organizationId: z.string(),
    actorId: z.string(),
    projectId: z.string(),
    taskId: z.string(),
    task: z.object({
      title: z.string(),
      status: z.string(),
      priority: z.string(),
      assigneeId: z.string().nullable()
    })
  }).strict(),
  z.object({
    type: z.literal("task.status_changed"),
    eventKey: z.string(),
    organizationId: z.string(),
    actorId: z.string(),
    projectId: z.string(),
    taskId: z.string(),
    task: z.object({
      title: z.string(),
      status: z.string(),
      priority: z.string(),
      assigneeId: z.string().nullable()
    })
  }).strict(),
  z.object({
    type: z.literal("task.updated"),
    eventKey: z.string(),
    organizationId: z.string(),
    actorId: z.string(),
    projectId: z.string(),
    taskId: z.string(),
    task: z.object({
      title: z.string(),
      status: z.string(),
      priority: z.string(),
      assigneeId: z.string().nullable()
    })
  }).strict(),
  z.object({
    type: z.literal("project.updated"),
    eventKey: z.string(),
    organizationId: z.string(),
    actorId: z.string(),
    projectId: z.string(),
    projectName: z.string()
  }).strict(),
  z.object({
    type: z.literal("invitation.created"),
    eventKey: z.string(),
    organizationId: z.string(),
    actorId: z.string(),
    invitationId: z.string(),
    email: z.email(),
    role: z.string()
  }).strict(),
  z.object({
    type: z.literal("milestone.completed"),
    eventKey: z.string(),
    organizationId: z.string(),
    actorId: z.string(),
    projectId: z.string(),
    milestoneId: z.string(),
    milestoneTitle: z.string()
  }).strict(),
  z.object({ type: z.literal("due_reminder.scan") }).strict()
]);

export const domainQueueName = "worksphere-domain-events";

export function redisConnectionOptions() {
  const connectionString = process.env.REDIS_URL;
  if (!connectionString) {
    throw new Error("REDIS_URL must be configured to use background jobs.");
  }

  const url = new URL(connectionString);
  if (url.protocol !== "redis:" && url.protocol !== "rediss:") {
    throw new Error("REDIS_URL must use redis:// or rediss://.");
  }

  const database = url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0;
  if (!Number.isInteger(database) || database < 0) {
    throw new Error("REDIS_URL contains an invalid database number.");
  }

  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 6379,
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    db: database,
    maxRetriesPerRequest: null,
    ...(url.protocol === "rediss:" ? { tls: {} } : {})
  };
}

let domainQueue: Queue<DomainQueueJob, unknown, string, DomainQueueJob, unknown, string> | undefined;

export function getDomainQueue() {
  if (!domainQueue) {
    domainQueue = new Queue<DomainQueueJob, unknown, string, DomainQueueJob, unknown, string>(domainQueueName, {
      connection: redisConnectionOptions(),
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: "exponential", delay: 1000 },
        removeOnComplete: 1000,
        removeOnFail: false
      }
    });
  }
  return domainQueue;
}

export async function closeDomainQueue() {
  if (domainQueue) {
    await domainQueue.close();
    domainQueue = undefined;
  }
}

export async function enqueueDomainEvent(
  event: DomainEvent,
  transaction?: Prisma.TransactionClient
) {
  const payload: import("../generated/client.js").Prisma.InputJsonValue = JSON.parse(
    JSON.stringify(event)
  );
  await (transaction ?? prisma).domainEventOutbox.upsert({
    where: { eventKey: event.type === "due_reminder.scan" ? "due-reminder-scan" : event.eventKey },
    create: {
      eventKey: event.type === "due_reminder.scan" ? "due-reminder-scan" : event.eventKey,
      eventType: event.type,
      payload
    },
    update: {}
  });
}
