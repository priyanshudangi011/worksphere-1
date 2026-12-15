import type { Request, Response } from "express";
import { AppError } from "../../errors/app-error.js";
import { auditedMutation } from "../audit/audited-mutation.js";
import { projectService } from "./project.service.js";
import { projectQuerySchema } from "./project.schemas.js";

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

export const projectController = {
  async create(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const userId = getUserId(request);
    const project = await auditedMutation(
      (transaction) => projectService.create(organizationId, userId, request.body, transaction),
      (result) => ({
        organizationId,
        actorId: userId,
        action: "project.created",
        resourceType: "project",
        resourceId: result.id
      }),
      (result) => ({
        type: "project.updated",
        eventKey: `project-created-${result.id}`,
        organizationId,
        actorId: userId,
        projectId: result.id,
        projectName: result.name
      })
    );
    response.status(201).json({ project });
  },

  async list(request: Request, response: Response) {
    const userId = getUserId(request);
    const query = Object.keys(request.query).length ? projectQuerySchema.parse(request.query) : undefined;
    const projects = await projectService.list(
      getParam(request, "organizationId"),
      userId,
      request.auth?.organizationRole === "TEAM_MEMBER",
      query
    );
    if (query) {
      response.status(200).json({ projects: projects.slice(0, query.pageSize),
        pagination: { page: query.page, pageSize: query.pageSize, hasNext: projects.length > query.pageSize } });
      return;
    }
    response.status(200).json({ projects });
  },

  async getById(request: Request, response: Response) {
    const project = await projectService.get(
      getParam(request, "organizationId"),
      getParam(request, "projectId")
    );
    response.status(200).json({ project });
  },

  async listMembers(request: Request, response: Response) {
    const members = await projectService.listMembers(
      getParam(request, "organizationId"),
      getParam(request, "projectId")
    );
    response.status(200).json({ members });
  },

  async update(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const projectId = getParam(request, "projectId");
    const project = await auditedMutation(
      (transaction) => projectService.update(organizationId, projectId, request.body, transaction),
      (result) => ({
        organizationId,
        actorId: getUserId(request),
        action: "project.updated",
        resourceType: "project",
        resourceId: projectId
      }),
      (result) => ({
        type: "project.updated",
        eventKey: `project-updated-${result.id}-${result.updatedAt.getTime()}`,
        organizationId,
        actorId: getUserId(request),
        projectId: result.id,
        projectName: result.name
      })
    );
    response.status(200).json({ project });
  },

  async delete(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const projectId = getParam(request, "projectId");
    await auditedMutation(
      (transaction) => projectService.delete(organizationId, projectId, transaction),
      () => ({
        organizationId,
        actorId: getUserId(request),
        action: "project.deleted",
        resourceType: "project",
        resourceId: projectId
      })
    );
    response.status(204).end();
  },

  async addMember(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const projectId = getParam(request, "projectId");
    const member = await auditedMutation(
      (transaction) => projectService.addMember(organizationId, projectId, request.body, transaction),
      (result) => ({
        organizationId,
        actorId: getUserId(request),
        action: "project.member_added",
        resourceType: "project",
        resourceId: projectId,
        metadata: { userId: result.userId, role: result.role }
      })
    );
    response.status(200).json({ member });
  },

  async removeMember(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const projectId = getParam(request, "projectId");
    const userId = getParam(request, "userId");
    await auditedMutation(
      (transaction) => projectService.removeMember(organizationId, projectId, userId, transaction),
      () => ({
        organizationId,
        actorId: getUserId(request),
        action: "project.member_removed",
        resourceType: "project",
        resourceId: projectId,
        metadata: { userId }
      })
    );
    response.status(204).end();
  },

  async listMilestones(request: Request, response: Response) {
    const milestones = await projectService.listMilestones(
      getParam(request, "organizationId"),
      getParam(request, "projectId")
    );
    response.status(200).json({ milestones });
  },

  async createMilestone(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const projectId = getParam(request, "projectId");
    const milestone = await auditedMutation(
      (transaction) => projectService.createMilestone(organizationId, projectId, request.body, transaction),
      (result) => ({
        organizationId,
        actorId: getUserId(request),
        action: "milestone.created",
        resourceType: "milestone",
        resourceId: result.id,
        metadata: { projectId }
      }),
      (result) => result.status === "COMPLETED" ? {
        type: "milestone.completed",
        eventKey: `milestone-completed-${result.id}`,
        organizationId,
        actorId: getUserId(request),
        projectId,
        milestoneId: result.id,
        milestoneTitle: result.title
      } : undefined
    );
    response.status(201).json({ milestone });
  },

  async updateMilestone(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const projectId = getParam(request, "projectId");
    const milestoneId = getParam(request, "milestoneId");
    const milestone = await auditedMutation(
      (transaction) => projectService.updateMilestone(
        organizationId,
        projectId,
        milestoneId,
        request.body,
        transaction
      ),
      () => ({
        organizationId,
        actorId: getUserId(request),
        action: "milestone.updated",
        resourceType: "milestone",
        resourceId: milestoneId,
        metadata: { projectId }
      }),
      (result) => result.status === "COMPLETED" ? {
        type: "milestone.completed",
        eventKey: `milestone-completed-${result.id}-${result.updatedAt.getTime()}`,
        organizationId,
        actorId: getUserId(request),
        projectId,
        milestoneId: result.id,
        milestoneTitle: result.title
      } : undefined
    );
    response.status(200).json({ milestone });
  },

  async deleteMilestone(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const projectId = getParam(request, "projectId");
    const milestoneId = getParam(request, "milestoneId");
    await auditedMutation(
      (transaction) => projectService.deleteMilestone(
        organizationId,
        projectId,
        milestoneId,
        transaction
      ),
      () => ({
        organizationId,
        actorId: getUserId(request),
        action: "milestone.deleted",
        resourceType: "milestone",
        resourceId: milestoneId,
        metadata: { projectId }
      })
    );
    response.status(204).end();
  }
};
