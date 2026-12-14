import type { NextFunction, Request, Response } from "express";
import { OrganizationRole } from "../generated/client.js";
import { prisma } from "../db/prisma.js";
import { AppError } from "../errors/app-error.js";
import { readAccessToken } from "../modules/auth/access-token.js";
import { accessCredential } from "../modules/auth/session-cookies.js";
import { sessionRepository } from "../modules/auth/session.repository.js";

declare global {
  namespace Express {
    interface Request {
      auth?: { userId: string; organizationRole?: OrganizationRole };
    }
  }
}

export async function authenticate(request: Request, _response: Response, next: NextFunction) {
  const token = accessCredential(request);
  if (!token) {
    return next(new AppError("Authentication required.", 401));
  }
  const identity = readAccessToken(token);
  if (!identity || !await sessionRepository.isActive(identity)) {
    return next(new AppError("Invalid or expired authentication token.", 401));
  }
  request.auth = { userId: identity.userId };
  next();
}

export function requirePlatformAdmin(request: Request, _response: Response, next: NextFunction) {
  if (!request.auth) {
    return next(new AppError("Authentication required.", 401));
  }

  return prisma.user
    .findUnique({ where: { id: request.auth.userId }, select: { platformRole: true } })
    .then((user) => {
      if (user?.platformRole !== "PLATFORM_ADMIN") {
        return next(new AppError("Insufficient permissions.", 403));
      }
      return next();
    })
    .catch(next);
}

export function requireOrganizationRole(...roles: OrganizationRole[]) {
  return (request: Request, _response: Response, next: NextFunction) => {
    const auth = request.auth;
    const userId = auth?.userId;
    const organizationId = request.params.organizationId;
    if (!auth || !userId) {
      return next(new AppError("Authentication required.", 401));
    }
    if (typeof organizationId !== "string" || !organizationId) {
      return next(new AppError("Organization is required.", 400));
    }

    return prisma.organizationMembership
      .findUnique({
        where: { organizationId_userId: { organizationId, userId } },
        select: { role: true }
      })
      .then((membership) => {
        if (!membership) {
          return next(new AppError("Organization not found.", 404));
        }
        if (!roles.includes(membership.role)) {
          return next(new AppError("Insufficient organization permissions.", 403));
        }
        auth.organizationRole = membership.role;
        return next();
      })
      .catch(next);
  };
}

export function requireProjectAccess(
  request: Request,
  _response: Response,
  next: NextFunction
) {
  const userId = request.auth?.userId;
  const organizationId = request.params.organizationId;
  const projectId = request.params.projectId;
  if (!userId) {
    return next(new AppError("Authentication required.", 401));
  }
  if (typeof organizationId !== "string" || typeof projectId !== "string") {
    return next(new AppError("Project is required.", 400));
  }

  return Promise.all([
    prisma.organizationMembership.findUnique({
      where: { organizationId_userId: { organizationId, userId } },
      select: { role: true }
    }),
    prisma.project.findFirst({
      where: { id: projectId, organizationId },
      select: { id: true }
    })
  ])
    .then(async ([membership, project]) => {
      if (!membership || !project) {
        return next(new AppError("Project not found.", 404));
      }

      request.auth!.organizationRole = membership.role;
      if (membership.role !== OrganizationRole.TEAM_MEMBER) {
        return next();
      }

      const projectMembership = await prisma.projectMembership.findUnique({
        where: { projectId_userId: { projectId, userId } },
        select: { userId: true }
      });
      if (!projectMembership) {
        return next(new AppError("Project not found.", 404));
      }
      return next();
    })
    .catch(next);
}

export function requireTaskAccess(
  request: Request,
  _response: Response,
  next: NextFunction
) {
  const userId = request.auth?.userId;
  const organizationId = request.params.organizationId;
  const projectId = request.params.projectId;
  const taskId = request.params.taskId;
  if (!userId) {
    return next(new AppError("Authentication required.", 401));
  }
  if (
    typeof organizationId !== "string" ||
    typeof projectId !== "string" ||
    typeof taskId !== "string"
  ) {
    return next(new AppError("Task is required.", 400));
  }

  return prisma.task
    .findFirst({
      where: {
        id: taskId,
        projectId,
        project: { organizationId },
        ...(request.auth?.organizationRole === OrganizationRole.TEAM_MEMBER
          ? { OR: [{ assigneeId: userId }, { createdById: userId }] }
          : {})
      },
      select: { id: true }
    })
    .then((task) => {
      if (!task) {
        return next(new AppError("Task not found.", 404));
      }
      return next();
    })
    .catch(next);
}
