import { AppError } from "../../errors/app-error.js";
import { prisma } from "../../db/prisma.js";
import { z } from "zod";

type AnalyticsSummary = {
  project_count: number;
  active_project_count: number;
  task_count: number;
  completed_task_count: number;
  overdue_task_count: number;
  task_completion_rate: number;
};

const analyticsSummarySchema = z.object({
  project_count: z.number().int().nonnegative(),
  active_project_count: z.number().int().nonnegative(),
  task_count: z.number().int().nonnegative(),
  completed_task_count: z.number().int().nonnegative(),
  overdue_task_count: z.number().int().nonnegative(),
  task_completion_rate: z.number().min(0).max(100)
}).strict();

export const analyticsService = {
  async getOrganizationSummary(organizationId: string): Promise<AnalyticsSummary> {
    const projects = await prisma.project.findMany({
      where: { organizationId },
      select: {
        status: true,
        tasks: { select: { status: true, dueAt: true }, take: 1001 }
      },
      take: 501
    });
    if (projects.length > 500 || projects.some((project) => project.tasks.length > 1000)) {
      throw new AppError("Analytics input exceeds the supported project or task limit.", 413);
    }
    const analyticsBaseUrl = process.env.ANALYTICS_API_URL ?? "http://localhost:8000";
    const endpoint = new URL("/analytics/summary", analyticsBaseUrl);
    if (
      (endpoint.protocol !== "http:" && endpoint.protocol !== "https:") ||
      endpoint.username ||
      endpoint.password
    ) {
      throw new Error("ANALYTICS_API_URL must be an HTTP(S) URL without embedded credentials.");
    }

    const serviceResponse = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        organization_id: organizationId,
        projects: projects.map((project) => ({
          status: project.status,
          tasks: project.tasks.map((task) => ({
            status: task.status,
            due_date: task.dueAt?.toISOString().slice(0, 10) ?? null
          }))
        }))
      }),
      signal: AbortSignal.timeout(5000)
    });
    if (!serviceResponse.ok) {
      throw new Error(`Analytics service returned HTTP ${serviceResponse.status}.`);
    }
    const result = analyticsSummarySchema.safeParse(await serviceResponse.json());
    if (!result.success) {
      throw new AppError("Analytics service returned an invalid response.", 502);
    }
    return result.data;
  }
};
