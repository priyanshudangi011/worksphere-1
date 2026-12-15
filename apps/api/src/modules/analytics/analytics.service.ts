import { AppError } from "../../errors/app-error.js";
import { prisma } from "../../db/prisma.js";
import { z } from "zod";

const count = z.number().int().nonnegative();
const cycleTimeFields = {
  completed_with_cycle_time: count,
  average_cycle_time_hours: z.number().nonnegative().nullable()
};

const workloadSchema = z.object({
  assignee_id: z.string().min(1).max(128).nullable(),
  task_count: count,
  open_task_count: count,
  completed_task_count: count,
  overdue_task_count: count,
  ...cycleTimeFields
}).strict();

const analyticsSummarySchema = z.object({
  project_count: z.number().int().nonnegative(),
  active_project_count: z.number().int().nonnegative(),
  task_count: z.number().int().nonnegative(),
  completed_task_count: z.number().int().nonnegative(),
  overdue_task_count: z.number().int().nonnegative(),
  task_completion_rate: z.number().min(0).max(100),
  ...cycleTimeFields,
  workload_by_assignee: z.array(workloadSchema)
}).strict();

type AnalyticsSummary = z.infer<typeof analyticsSummarySchema>;

const localAnalyticsHosts = new Set(["localhost", "127.0.0.1", "[::1]", "analytics"]);

export const analyticsService = {
  async getOrganizationSummary(organizationId: string, teamMemberId?: string): Promise<AnalyticsSummary> {
    const serviceSecret = process.env.ANALYTICS_SERVICE_SECRET;
    const endpoint = URL.parse("/analytics/summary", process.env.ANALYTICS_API_URL ?? "http://localhost:8000");
    if (!serviceSecret || serviceSecret.length < 32 || serviceSecret.length > 128 ||
      /[^A-Za-z0-9_-]/.test(serviceSecret) || !endpoint ||
      endpoint.username || endpoint.password ||
      (endpoint.protocol !== "https:" &&
        (endpoint.protocol !== "http:" || !localAnalyticsHosts.has(endpoint.hostname)))) {
      throw new AppError("Analytics service is unavailable.", 503);
    }

    const projects = await prisma.project.findMany({
      where: {
        organizationId,
        ...(teamMemberId ? { members: { some: { userId: teamMemberId } } } : {})
      },
      select: {
        status: true,
        tasks: {
          ...(teamMemberId ? { where: { OR: [{ assigneeId: teamMemberId }, { createdById: teamMemberId }] } } : {}),
          select: { id: true, status: true, dueAt: true, assigneeId: true, createdAt: true },
          take: 1001
        }
      },
      take: 501
    });
    if (projects.length > 500 || projects.some((project) => project.tasks.length > 1000)) {
      throw new AppError("Analytics input exceeds the supported project or task limit.", 413);
    }
    const completedTaskIds = projects.flatMap(({ tasks }) => tasks
      .filter(({ status }) => status === "DONE")
      .map(({ id }) => id));
    // Only explicit transitions are reliable completion evidence. Keep the lookup scoped
    // to the same tenant and visible tasks, with at most one result per task.
    const transitions = completedTaskIds.length === 0 ? [] : await prisma.$queryRaw<
      { taskId: string; completedAt: Date }[]
    >`
      SELECT task.id AS "taskId", completion."createdAt" AS "completedAt"
      FROM jsonb_array_elements_text(${JSON.stringify(completedTaskIds)}::jsonb) AS task(id)
      CROSS JOIN LATERAL (
        SELECT audit."createdAt"
        FROM "AuditLog" audit
        WHERE audit."organizationId" = ${organizationId}
          AND audit."resourceType" = 'task' AND audit."resourceId" = task.id
          AND audit.action IN ('task.status_changed', 'task.updated')
          AND audit.metadata #>> '{after,status}' = 'DONE'
          AND audit.metadata #>> '{before,status}' IN ('TODO', 'IN_PROGRESS', 'IN_REVIEW', 'BLOCKED')
        ORDER BY audit."createdAt" DESC, audit.id DESC
        LIMIT 1
      ) completion
    `;
    const completionByTask = new Map(transitions.map(({ taskId, completedAt }) => [taskId, completedAt]));

    let payload: unknown;
    try {
      const serviceResponse = await fetch(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${serviceSecret}`
        },
        body: JSON.stringify({
          organization_id: organizationId,
          projects: projects.map((project) => ({
            status: project.status,
            tasks: project.tasks.map((task) => {
              const completion = completionByTask.get(task.id);
              return {
                status: task.status,
                due_date: task.dueAt?.toISOString().slice(0, 10) ?? null,
                assignee_id: task.assigneeId,
                created_at: task.createdAt.toISOString(),
                completed_at: completion && completion >= task.createdAt
                  ? completion.toISOString()
                  : null
              };
            })
          }))
        }),
        redirect: "error",
        signal: AbortSignal.timeout(5000)
      });
      payload = serviceResponse.ok ? await serviceResponse.json() : null;
    } catch {
      // Upstream errors and payloads may contain credentials or tenant data.
      throw new AppError("Analytics service request failed.", 502);
    }
    if (payload === null) {
      throw new AppError("Analytics service request failed.", 502);
    }
    const result = analyticsSummarySchema.safeParse(payload);
    if (!result.success) {
      throw new AppError("Analytics service returned an invalid response.", 502);
    }
    return result.data;
  }
};
