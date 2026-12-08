import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { OrganizationRole } from "../generated/client.js";
import { prisma } from "../db/prisma.js";
import { AppError } from "../errors/app-error.js";

declare global {
  namespace Express {
    interface Request {
      auth?: { userId: string; organizationRole?: OrganizationRole };
    }
  }
}

export function authenticate(request: Request, _response: Response, next: NextFunction) {
  const authorization = request.header("authorization");
  const [scheme, bearerToken, ...extra] = (authorization ?? "").split(" ");
  const cookieToken = request.headers.cookie
    ?.split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith("worksphere_access="))
    ?.slice("worksphere_access=".length);
  const token = authorization ? bearerToken : cookieToken;
  const secret = process.env.JWT_SECRET;

  if (
    (authorization && (scheme !== "Bearer" || !token || extra.length > 0)) ||
    !token
  ) {
    return next(new AppError("Authentication required.", 401));
  }
  if (!secret || secret.length < 32) {
    return next(new Error("JWT_SECRET must be configured with at least 32 characters."));
  }

  try {
    const claims = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (typeof claims === "string" || typeof claims.sub !== "string") {
      return next(new AppError("Invalid authentication token.", 401));
    }
    request.auth = { userId: claims.sub };
    return next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.NotBeforeError) {
      return next(new AppError("Invalid or expired authentication token.", 401));
    }
    return next(error);
  }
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
