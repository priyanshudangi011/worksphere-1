import { OutboxStatus } from "../generated/client.js";
import { prisma } from "../db/prisma.js";
import { AppError } from "../errors/app-error.js";
import { Router } from "express";
import { getDomainQueue } from "../jobs/domain-queue.js";
import { authenticate, requirePlatformAdmin } from "../middleware/authenticate.js";

export const adminRouter = Router();

adminRouter.use(authenticate, requirePlatformAdmin);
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
