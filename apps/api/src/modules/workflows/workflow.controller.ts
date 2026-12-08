import type { Request, Response } from "express";
import { AppError } from "../../errors/app-error.js";
import { auditedMutation } from "../audit/audited-mutation.js";
import { workflowService } from "./workflow.service.js";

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

export const workflowController = {
  async create(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const workflow = await auditedMutation(
      (transaction) => workflowService.create(organizationId, request.body, transaction),
      (result) => ({
        organizationId,
        actorId: getUserId(request),
        action: "workflow.created",
        resourceType: "workflow",
        resourceId: result.id
      })
    );
    response.status(201).json({ workflow });
  },

  async list(request: Request, response: Response) {
    const workflows = await workflowService.list(getParam(request, "organizationId"));
    response.status(200).json({ workflows });
  },

  async update(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const workflowId = getParam(request, "workflowId");
    const workflow = await auditedMutation(
      (transaction) => workflowService.update(organizationId, workflowId, request.body, transaction),
      () => ({
        organizationId,
        actorId: getUserId(request),
        action: "workflow.updated",
        resourceType: "workflow",
        resourceId: workflowId
      })
    );
    response.status(200).json({ workflow });
  },

  async delete(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const workflowId = getParam(request, "workflowId");
    await auditedMutation(
      (transaction) => workflowService.delete(organizationId, workflowId, transaction),
      () => ({
        organizationId,
        actorId: getUserId(request),
        action: "workflow.deleted",
        resourceType: "workflow",
        resourceId: workflowId
      })
    );
    response.status(204).end();
  },

  async listExecutions(request: Request, response: Response) {
    const executions = await workflowService.listExecutions(
      getParam(request, "organizationId"),
      getParam(request, "workflowId")
    );
    response.status(200).json({ executions });
  }
};
