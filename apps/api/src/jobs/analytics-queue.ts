import { createHash } from "node:crypto";
import { Queue, UnrecoverableError, Worker } from "bullmq";
import { prisma } from "../db/prisma.js";
import { AppError } from "../errors/app-error.js";
import type { OrganizationRole } from "../generated/client.js";
import { analyticsService } from "../modules/analytics/analytics.service.js";
import { workspaceRevision } from "../modules/organizations/workspace-events.js";
import { redisConnectionOptions } from "./domain-queue.js";

export type AnalyticsJobScope = { organizationId: string; userId: string; role: OrganizationRole };
type Summary = Awaited<ReturnType<typeof analyticsService.getOrganizationSummary>>;
type CompletedAnalytics = { summary: Summary; revision?: Awaited<ReturnType<typeof workspaceRevision>> };
const queueName = "worksphere-analytics";
let queue: Queue<AnalyticsJobScope, CompletedAnalytics> | undefined;

function analyticsQueue() {
  if (!queue) {
    queue = new Queue<AnalyticsJobScope, CompletedAnalytics>(queueName, {
      connection: {
        ...redisConnectionOptions(),
        connectTimeout: 800,
        commandTimeout: 1_000,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        retryStrategy: (attempt) => Math.min(attempt * 100, 1_000)
      },
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 1_000 },
        removeOnComplete: { age: 300, count: 200 },
        removeOnFail: { age: 3_600, count: 1_000 }
      }
    });
    queue.on("error", () => {});
  }
  return queue;
}

export async function closeAnalyticsQueue() {
  const active = queue;
  queue = undefined;
  await active?.close();
}

async function useQueue<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation(controller.signal),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Queue deadline exceeded")), 1_500);
      })
    ]);
  } catch {
    throw new AppError("Analytics queue is unavailable.", 503);
  } finally {
    controller.abort();
    clearTimeout(timer);
  }
}

export async function enqueueAnalytics(scope: AnalyticsJobScope) {
  // Coalesce repeat clicks within a short window. Tenant, user and role are part of the identity.
  const jobId = createHash("sha256").update(JSON.stringify([
    scope.organizationId, scope.userId, scope.role, Math.floor(Date.now() / 15_000)
  ])).digest("hex");
  await useQueue(async signal => {
    const client = analyticsQueue();
    await client.waitUntilReady();
    signal.throwIfAborted();
    return client.add("summary", scope, { jobId });
  });
  return jobId;
}

export async function readAnalyticsJob(scope: AnalyticsJobScope, jobId: string) {
  const job = await useQueue(() => analyticsQueue().getJob(jobId));
  if (!job || job.data.organizationId !== scope.organizationId ||
      job.data.userId !== scope.userId || job.data.role !== scope.role) {
    throw new AppError("Analytics job not found.", 404);
  }
  const state = await useQueue(() => job.getState());
  if (state === "completed") {
    if (!job.finishedOn || Date.now() - job.finishedOn > 300_000) {
      throw new AppError("Analytics job not found.", 404);
    }
    if (scope.role === "TEAM_MEMBER") {
      const revision = await workspaceRevision(scope.organizationId, scope.userId, scope.role);
      if (revision.projects !== job.returnvalue.revision?.projects || revision.tasks !== job.returnvalue.revision?.tasks) {
        return { status: "expired" };
      }
    }
    return { status: "completed", summary: job.returnvalue.summary };
  }
  if (state === "failed") {
    return { status: "failed" };
  }
  if (state === "unknown") {
    throw new AppError("Analytics job not found.", 404);
  }
  return { status: "pending" };
}

export function startAnalyticsWorker() {
  const worker = new Worker<AnalyticsJobScope, CompletedAnalytics>(queueName, async (job) => {
    const { organizationId, userId, role } = job.data;
    const membership = await prisma.organizationMembership.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: { role: true }
    });
    if (membership?.role !== role) {
      throw new UnrecoverableError("Analytics access changed.");
    }
    try {
      const teamMember = role === "TEAM_MEMBER";
      const revision = teamMember ? await workspaceRevision(organizationId, userId, role) : undefined;
      const summary = await analyticsService.getOrganizationSummary(organizationId, teamMember ? userId : undefined);
      if (revision) {
        const current = await workspaceRevision(organizationId, userId, role);
        if (revision.projects !== current.projects || revision.tasks !== current.tasks) {
          throw new Error("Analytics scope changed during calculation.");
        }
      }
      return { summary, revision };
    } catch (error) {
      if (error instanceof AppError && error.statusCode < 500) {
        throw new UnrecoverableError("Analytics input is unsupported.");
      }
      throw new Error("Analytics calculation failed.");
    }
  }, { connection: redisConnectionOptions(), concurrency: 2 });
  worker.on("error", () => console.error(JSON.stringify({ event: "analytics.worker_error" })));
  return worker;
}
