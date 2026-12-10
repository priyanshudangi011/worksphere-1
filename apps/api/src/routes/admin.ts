import { OutboxStatus } from "../generated/client.js";
import { prisma } from "../db/prisma.js";
import { AppError } from "../errors/app-error.js";
import { Router } from "express";
import { getDomainQueue } from "../jobs/domain-queue.js";
import { authenticate, requirePlatformAdmin } from "../middleware/authenticate.js";
import { z } from "zod";

export const adminRouter = Router();

adminRouter.use(authenticate, requirePlatformAdmin);
const adminListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(100).optional()
}).strict();

adminRouter.get("/summary", async (_request, response) => {
  const [users, organizations, projects, tasks] = await Promise.all([
    prisma.user.count(),
    prisma.organization.count(),
    prisma.project.count(),
    prisma.task.count()
  ]);
  response.status(200).json({ users, organizations, projects, tasks });
});

adminRouter.get("/organizations", async (request, response) => {
  const query = adminListQuerySchema.parse(request.query);
  const where = query.search
    ? {
        OR: [
          { name: { contains: query.search, mode: "insensitive" as const } },
          { slug: { contains: query.search, mode: "insensitive" as const } }
        ]
      }
    : {};
  const [organizations, total] = await Promise.all([
    prisma.organization.findMany({
      where,
      select: {
        id: true,
        name: true,
        slug: true,
        createdAt: true,
        _count: { select: { memberships: true, projects: true } }
      },
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize
    }),
    prisma.organization.count({ where })
  ]);
  response.status(200).json({
    organizations,
    pagination: { page: query.page, pageSize: query.pageSize, total }
  });
});

adminRouter.get("/users", async (request, response) => {
  const query = adminListQuerySchema.parse(request.query);
  const where = query.search
    ? {
        OR: [
          { name: { contains: query.search, mode: "insensitive" as const } },
          { email: { contains: query.search, mode: "insensitive" as const } }
        ]
      }
    : {};
  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        platformRole: true,
        createdAt: true,
        _count: { select: { memberships: true } }
      },
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize
    }),
    prisma.user.count({ where })
  ]);
  response.status(200).json({
    users,
    pagination: { page: query.page, pageSize: query.pageSize, total }
  });
});

adminRouter.get("/jobs", async (_request, response) => {
  const [jobs, outbox] = await Promise.all([
    getDomainQueue().getJobCounts(
      "waiting",
      "active",
      "completed",
      "failed",
      "delayed",
      "waiting-children"
    ),
    prisma.domainEventOutbox.groupBy({
      by: ["status"],
      _count: { _all: true }
    })
  ]);
  response.status(200).json({
    jobs,
    outbox: Object.fromEntries(
      outbox.map((item) => [item.status.toLowerCase(), item._count._all])
    )
  });
});

adminRouter.get("/jobs/outbox/failed", async (_request, response) => {
  const events = await prisma.domainEventOutbox.findMany({
    where: { status: OutboxStatus.FAILED },
    select: {
      id: true,
      eventType: true,
      attempts: true,
      lastError: true,
      createdAt: true
    },
    orderBy: { createdAt: "desc" },
    take: 50
  });
  response.status(200).json({ events });
});

adminRouter.post("/jobs/outbox/:eventId/retry", async (request, response) => {
  const eventId = request.params.eventId;
  if (typeof eventId !== "string" || !eventId) {
    throw new AppError("Outbox event is required.", 400);
  }
  const result = await prisma.domainEventOutbox.updateMany({
    where: { id: eventId, status: OutboxStatus.FAILED },
    data: {
      status: OutboxStatus.PENDING,
      attempts: 0,
      availableAt: new Date(),
      claimedAt: null,
      claimToken: null,
      lastError: null
    }
  });
  if (result.count === 0) {
    throw new AppError("Failed outbox event not found.", 404);
  }
  response.status(202).json({ status: "queued" });
});
