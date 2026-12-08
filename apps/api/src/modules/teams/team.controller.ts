import type { Request, Response } from "express";
import { AppError } from "../../errors/app-error.js";
import { auditedMutation } from "../audit/audited-mutation.js";
import { teamService } from "./team.service.js";

function getParam(request: Request, key: string) {
  const value = request.params[key];
  if (typeof value !== "string" || !value) {
    throw new AppError(`${key} is required.`, 400);
  }
  return value;
}

function getUserId(request: Request) {
  if (!request.auth) {
    throw new AppError("Authentication required.", 401);
  }
  return request.auth.userId;
}

export const teamController = {
  async create(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const userId = getUserId(request);
    const team = await auditedMutation(
      (transaction) => teamService.create(organizationId, userId, request.body, transaction),
      (result) => ({
        organizationId,
        actorId: userId,
        action: "team.created",
        resourceType: "team",
        resourceId: result.id
      })
    );
    response.status(201).json({ team });
  },

  async list(request: Request, response: Response) {
    const teams = await teamService.list(getParam(request, "organizationId"));
    response.status(200).json({ teams });
  },

  async update(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const teamId = getParam(request, "teamId");
    const team = await auditedMutation(
      (transaction) => teamService.update(organizationId, teamId, request.body, transaction),
      () => ({
        organizationId,
        actorId: getUserId(request),
        action: "team.updated",
        resourceType: "team",
        resourceId: teamId
      })
    );
    response.status(200).json({ team });
  },

  async delete(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const teamId = getParam(request, "teamId");
    await auditedMutation(
      (transaction) => teamService.delete(organizationId, teamId, transaction),
      () => ({
        organizationId,
        actorId: getUserId(request),
        action: "team.deleted",
        resourceType: "team",
        resourceId: teamId
      })
    );
    response.status(204).end();
  },

  async addMember(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const teamId = getParam(request, "teamId");
    const member = await auditedMutation(
      (transaction) => teamService.addMember(
        organizationId,
        teamId,
        request.body,
        transaction
      ),
      (result) => ({
        organizationId,
        actorId: getUserId(request),
        action: "team.member_added",
        resourceType: "team",
        resourceId: teamId,
        metadata: { userId: result.userId, role: result.role }
      })
    );
    response.status(200).json({ member });
  },

  async removeMember(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const teamId = getParam(request, "teamId");
    const userId = getParam(request, "userId");
    await auditedMutation(
      (transaction) => teamService.removeMember(organizationId, teamId, userId, transaction),
      () => ({
        organizationId,
        actorId: getUserId(request),
        action: "team.member_removed",
        resourceType: "team",
        resourceId: teamId,
        metadata: { userId }
      })
    );
    response.status(204).end();
  }
};
