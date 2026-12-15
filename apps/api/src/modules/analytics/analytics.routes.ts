import { OrganizationRole } from "../../generated/client.js";
import { Router } from "express";
import { authenticate, requireOrganizationRole } from "../../middleware/authenticate.js";
import { analyticsController } from "./analytics.controller.js";
import { enqueueAnalytics, readAnalyticsJob } from "../../jobs/analytics-queue.js";
import { AppError } from "../../errors/app-error.js";
import { prisma } from "../../db/prisma.js";
import { z } from "zod";

export const analyticsRouter = Router({ mergeParams: true });

analyticsRouter.use(authenticate);

const progressQuery = z.object({
  projectIds: z.string().max(1290).transform(value => [...new Set(value.split(","))])
    .pipe(z.array(z.string().min(1).max(128)).min(1).max(10))
}).strict();
const trendsQuery = z.object({ days: z.enum(["7", "30", "90"]).default("30").transform(Number) }).strict();

analyticsRouter.get("/project-progress", requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER), async (request, response) => {
  const { projectIds } = progressQuery.parse(request.query);
  const organizationId = request.params.organizationId as string;
  const counts = await prisma.task.groupBy({
    by: ["projectId", "status"],
    where: { projectId: { in: projectIds }, project: { organizationId } },
    _count: { _all: true }
  });
  const progress = counts.map(item => ({ projectId: item.projectId, status: item.status, count: item._count._all }));
  response.set("Cache-Control", "no-store").json({ progress });
});

analyticsRouter.get("/task-trends", requireOrganizationRole(OrganizationRole.ORGANIZATION_OWNER), async (request, response) => {
  const { days } = trendsQuery.parse(request.query);
  const organizationId = request.params.organizationId as string;
  const asOf = new Date();
  const dayMilliseconds = 86_400_000;
  const from = new Date((Math.floor(asOf.getTime() / dayMilliseconds) - days + 1) * dayMilliseconds);
  const rows = await prisma.$queryRaw<{ day: string; created: bigint; completed: bigint }[]>`
    SELECT to_char("createdAt", 'YYYY-MM-DD') AS day,
      count(*) FILTER (WHERE action = 'task.created') AS created,
      count(*) FILTER (WHERE action IN ('task.updated', 'task.status_changed')
        AND metadata #>> '{before,status}' <> 'DONE' AND metadata #>> '{after,status}' = 'DONE') AS completed
    FROM "AuditLog"
    WHERE "organizationId" = ${organizationId} AND "resourceType" = 'task'
      AND "createdAt" >= ${from} AND "createdAt" <= ${asOf}
      AND action IN ('task.created', 'task.updated', 'task.status_changed')
    GROUP BY 1 ORDER BY 1
  `;
  response.set("Cache-Control", "no-store").json({
    from: from.toISOString(), asOf: asOf.toISOString(),
    days: rows.map(row => ({ day: row.day, created: Number(row.created), completed: Number(row.completed) }))
  });
});
analyticsRouter.get(
  "/summary",
  requireOrganizationRole(...Object.values(OrganizationRole)),
  analyticsController.summary
);

analyticsRouter.post("/summary/jobs", requireOrganizationRole(...Object.values(OrganizationRole)), async (request, response) => {
  const webOrigin = new URL(process.env.WEB_ORIGIN ?? "http://localhost:3000").origin;
  const origin = request.get("origin");
  if ((origin && origin !== webOrigin) || request.get("sec-fetch-site") === "cross-site") {
    throw new AppError("Request origin is not allowed.", 403);
  }
  const { userId, organizationRole: role } = request.auth!;
  const organizationId = request.params.organizationId as string;
  const jobId = await enqueueAnalytics({ organizationId, userId, role: role! });
  response.status(202).set("Cache-Control", "no-store").json({ jobId });
});

analyticsRouter.get("/summary/jobs/:jobId", requireOrganizationRole(...Object.values(OrganizationRole)), async (request, response) => {
  const jobId = request.params.jobId;
  if (typeof jobId !== "string" || !/^[a-f0-9]{64}$/.test(jobId)) {
    throw new AppError("Analytics job not found.", 404);
  }
  const { userId, organizationRole: role } = request.auth!;
  const organizationId = request.params.organizationId as string;
  const result = await readAnalyticsJob({ organizationId, userId, role: role! }, jobId);
  response.set("Cache-Control", "no-store").json(result);
});
