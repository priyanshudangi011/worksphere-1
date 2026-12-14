import type { Request, Response } from "express";
import { Prisma, type OrganizationRole } from "../../generated/client.js";
import { prisma } from "../../db/prisma.js";
import { AppError } from "../../errors/app-error.js";
import { readAccessToken } from "../auth/access-token.js";
import { accessCredential } from "../auth/session-cookies.js";
import { sessionRepository } from "../auth/session.repository.js";

const pollIntervalMs = 3_000;
const leaseMs = 60_000;
const activeStreams = new Map<string, number>();
let streamCount = 0;

export async function workspaceRevision(organizationId: string, userId: string, role: OrganizationRole) {
  const member = role === "TEAM_MEMBER";
  const [revision] = await prisma.$queryRaw<{ projects: string; tasks: string }[]>`
    WITH visible_projects AS (
      SELECT p.id, p."updatedAt" FROM "Project" p
      WHERE p."organizationId" = ${organizationId}
      ${member ? Prisma.sql`AND EXISTS (
        SELECT 1 FROM "ProjectMembership" m WHERE m."projectId" = p.id AND m."userId" = ${userId}
      )` : Prisma.empty}
    )
    SELECT (
      SELECT COALESCE(sum(hashtextextended(p.id || ':' || p."updatedAt"::text, 0)), 0)::text
      FROM visible_projects p
    ) AS projects, (
      SELECT COALESCE(sum(hashtextextended(t.id || ':' || t.version::text, 0)), 0)::text
      FROM "Task" t JOIN visible_projects p ON p.id = t."projectId"
      ${member ? Prisma.sql`WHERE t."assigneeId" = ${userId} OR t."createdById" = ${userId}` : Prisma.empty}
    ) AS tasks
  `;
  return revision;
}

export function streamWorkspaceEvents(request: Request, response: Response) {
  const organizationId = request.params.organizationId;
  const token = accessCredential(request);
  const identity = readAccessToken(token);
  if (!identity || !request.auth?.organizationRole) {
    throw new AppError("Authentication required.", 401);
  }
  if (typeof organizationId !== "string") {
    throw new AppError("Organization is required.", 400);
  }
  const userStreams = activeStreams.get(identity.userId) ?? 0;
  if (streamCount >= 128 || userStreams >= 6) {
    throw new AppError("Too many live connections.", 429);
  }

  const userId = identity.userId;
  const scopedOrganizationId = organizationId;
  const session = identity;
  streamCount += 1;
  activeStreams.set(userId, userStreams + 1);
  let previous: Awaited<ReturnType<typeof workspaceRevision>> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let polling = false;
  let released = false;
  function releaseSlot() {
    if (!closed || polling || released) {
      return;
    }
    released = true;
    streamCount -= 1;
    const remaining = (activeStreams.get(userId) ?? 1) - 1;
    if (remaining) {
      activeStreams.set(userId, remaining);
    } else {
      activeStreams.delete(userId);
    }
  }
  const lease = setTimeout(() => response.end(), leaseMs);
  response.once("close", () => {
    closed = true;
    clearTimeout(lease);
    clearTimeout(timer);
    releaseSlot();
  });
  response.status(200).set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no"
  });
  response.flushHeaders();

  async function poll() {
    if (closed) {
      return;
    }
    polling = true;
    try {
      if (!readAccessToken(token) || !await sessionRepository.isActive(session)) {
        response.end();
        return;
      }
      const membership = await prisma.organizationMembership.findUnique({
        where: { organizationId_userId: { organizationId: scopedOrganizationId, userId } },
        select: { role: true }
      });
      if (closed) {
        return;
      }
      if (!membership) {
        response.end();
        return;
      }
      const revision = await workspaceRevision(scopedOrganizationId, userId, membership.role);
      if (closed) {
        return;
      }
      const projects = previous?.projects !== revision.projects;
      const tasks = previous?.tasks !== revision.tasks;
      previous = revision;
      const message = projects || tasks
        ? `id: ${revision.projects}/${revision.tasks}\nevent: workspace-changed\ndata: ${JSON.stringify({ projects, tasks })}\n\n`
        : ": keep-alive\n\n";
      if (!response.write(message)) {
        response.end();
        return;
      }
      timer = setTimeout(() => void poll(), pollIntervalMs);
    } catch {
      if (!closed) {
        response.end();
      }
    } finally {
      polling = false;
      releaseSlot();
    }
  }

  void poll();
}
