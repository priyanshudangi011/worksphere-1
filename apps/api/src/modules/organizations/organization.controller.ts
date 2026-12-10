import type { Request, Response } from "express";
import { AppError } from "../../errors/app-error.js";
import { auditedMutation } from "../audit/audited-mutation.js";
import { organizationService } from "./organization.service.js";

function getUserId(request: Request) {
  if (!request.auth) {
    throw new AppError("Authentication required.", 401);
  }
  return request.auth.userId;
}

function getOrganizationId(request: Request) {
  const organizationId = request.params.organizationId;
  if (typeof organizationId !== "string" || !organizationId) {
    throw new AppError("Organization is required.", 400);
  }
  return organizationId;
}

function getMemberUserId(request: Request) {
  const memberUserId = request.params.userId;
  if (typeof memberUserId !== "string" || !memberUserId) {
    throw new AppError("Organization member is required.", 400);
  }
  return memberUserId;
}

export const organizationController = {
  async create(request: Request, response: Response) {
    const userId = getUserId(request);
    const organization = await auditedMutation(
      (transaction) => organizationService.create(request.body, userId, transaction),
      (result) => ({
        organizationId: result.id,
        actorId: userId,
        action: "organization.created",
        resourceType: "organization",
        resourceId: result.id
      })
    );
    response.status(201).json({ organization });
  },

  async list(request: Request, response: Response) {
    const organizations = await organizationService.listForUser(getUserId(request));
    response.status(200).json({ organizations });
  },

  async listMembers(request: Request, response: Response) {
    const members = await organizationService.listMembers(getOrganizationId(request));
    response.status(200).json({ members });
  },

  async removeMember(request: Request, response: Response) {
    const userId = getUserId(request);
    const organizationId = getOrganizationId(request);
    const memberUserId = getMemberUserId(request);
    await auditedMutation(
      (transaction) => organizationService.removeMember(
        organizationId,
        userId,
        memberUserId,
        transaction
      ),
      () => ({
        organizationId,
        actorId: userId,
        action: "organization.member_removed",
        resourceType: "organization_membership",
        resourceId: memberUserId
      })
    );
    response.status(204).end();
  },

  async getById(request: Request, response: Response) {
    const organization = await organizationService.getForUser(
      getOrganizationId(request),
      getUserId(request)
    );
    response.status(200).json({ organization });
  },

  async update(request: Request, response: Response) {
    const userId = getUserId(request);
    const organizationId = getOrganizationId(request);
    const organization = await auditedMutation(
      (transaction) => organizationService.updateForOwner(
        organizationId,
        userId,
        request.body,
        transaction
      ),
      () => ({
        organizationId,
        actorId: userId,
        action: "organization.updated",
        resourceType: "organization",
        resourceId: organizationId
      })
    );
    response.status(200).json({ organization });
  },

  async delete(request: Request, response: Response) {
    const userId = getUserId(request);
    const organizationId = getOrganizationId(request);
    await auditedMutation(
      (transaction) => organizationService.deleteForOwner(organizationId, userId, transaction),
      () => ({
        organizationId,
        actorId: userId,
        action: "organization.deleted",
        resourceType: "organization",
        resourceId: organizationId
      })
    );
    response.status(204).end();
  }
};
