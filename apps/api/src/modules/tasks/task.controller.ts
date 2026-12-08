import type { Request, Response } from "express";
import { attachmentStorageService } from "./attachment-storage.service.js";
import { OrganizationRole } from "../../generated/client.js";
import { AppError } from "../../errors/app-error.js";
import { auditedMutation } from "../audit/audited-mutation.js";
import { taskService } from "./task.service.js";
import { taskQuerySchema } from "./task.schemas.js";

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

function getRole(request: Request) {
  const role = request.auth?.organizationRole;
  if (!role) {
    throw new AppError("Organization membership is required.", 403);
  }
  return role;
}

export const taskController = {
  async list(request: Request, response: Response) {
    const query = taskQuerySchema.parse(request.query);
    const tasks = await taskService.list(
      getParam(request, "organizationId"),
      getParam(request, "projectId"),
      query,
      getUserId(request),
      getRole(request)
    );
    response.status(200).json({
      tasks,
      pagination: { page: query.page, pageSize: query.pageSize }
    });
  },

  async getById(request: Request, response: Response) {
    const task = await taskService.get(
      getParam(request, "organizationId"),
      getParam(request, "projectId"),
      getParam(request, "taskId")
    );
    response.status(200).json({ task });
  },

  async create(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const projectId = getParam(request, "projectId");
    const userId = getUserId(request);
    const task = await auditedMutation(
      (transaction) => taskService.create(organizationId, projectId, userId, request.body, transaction),
      (result) => ({
        organizationId,
        actorId: userId,
        action: "task.created",
        resourceType: "task",
        resourceId: result.id,
        metadata: { projectId }
      }),
      (result) => ({
        type: "task.created",
        eventKey: `task-created-${result.id}`,
        organizationId,
        actorId: userId,
        projectId,
        taskId: result.id,
        task: {
          title: result.title,
          status: result.status,
          priority: result.priority,
          assigneeId: result.assigneeId
        }
      })
    );
    response.status(201).json({ task });
  },

  async update(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const projectId = getParam(request, "projectId");
    const taskId = getParam(request, "taskId");
    const task = await auditedMutation(
      (transaction) => taskService.update(organizationId, projectId, taskId, request.body, transaction),
      () => ({
        organizationId,
        actorId: getUserId(request),
        action: "task.updated",
        resourceType: "task",
        resourceId: taskId,
        metadata: { projectId }
      }),
      (result) => ({
        type: "task.updated",
        eventKey: `task-updated-${result.id}-${result.updatedAt.getTime()}`,
        organizationId,
        actorId: getUserId(request),
        projectId,
        taskId: result.id,
        task: {
          title: result.title,
          status: result.status,
          priority: result.priority,
          assigneeId: result.assigneeId
        }
      })
    );
    response.status(200).json({ task });
  },

  async updateStatus(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const projectId = getParam(request, "projectId");
    const taskId = getParam(request, "taskId");
    const task = await auditedMutation(
      (transaction) => taskService.updateStatus(
        organizationId,
        projectId,
        taskId,
        getUserId(request),
        getRole(request),
        request.body,
        transaction
      ),
      (result) => ({
        organizationId,
        actorId: getUserId(request),
        action: "task.status_changed",
        resourceType: "task",
        resourceId: taskId,
        metadata: { projectId, status: result.status }
      }),
      (result) => ({
        type: "task.status_changed",
        eventKey: `task-status-${result.id}-${result.updatedAt.getTime()}`,
        organizationId,
        actorId: getUserId(request),
        projectId,
        taskId: result.id,
        task: {
          title: result.title,
          status: result.status,
          priority: result.priority,
          assigneeId: result.assigneeId
        }
      })
    );
    response.status(200).json({ task });
  },

  async delete(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const projectId = getParam(request, "projectId");
    const taskId = getParam(request, "taskId");
    await auditedMutation(
      (transaction) => taskService.delete(organizationId, projectId, taskId, transaction),
      () => ({
        organizationId,
        actorId: getUserId(request),
        action: "task.deleted",
        resourceType: "task",
        resourceId: taskId,
        metadata: { projectId }
      })
    );
    response.status(204).end();
  },

  async listComments(request: Request, response: Response) {
    const comments = await taskService.listComments(
      getParam(request, "organizationId"),
      getParam(request, "projectId"),
      getParam(request, "taskId")
    );
    response.status(200).json({ comments });
  },

  async createComment(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const projectId = getParam(request, "projectId");
    const taskId = getParam(request, "taskId");
    const userId = getUserId(request);
    const comment = await auditedMutation(
      (transaction) => taskService.createComment(
        organizationId,
        projectId,
        taskId,
        userId,
        request.body,
        transaction
      ),
      (result) => ({
        organizationId,
        actorId: userId,
        action: "task.comment_added",
        resourceType: "task",
        resourceId: taskId,
        metadata: { projectId, commentId: result.id }
      })
    );
    response.status(201).json({ comment });
  },

  async listAttachments(request: Request, response: Response) {
    const attachments = await taskService.listAttachments(
      getParam(request, "organizationId"),
      getParam(request, "projectId"),
      getParam(request, "taskId")
    );
    response.status(200).json({ attachments });
  },

  async createAttachmentMetadata(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const projectId = getParam(request, "projectId");
    const taskId = getParam(request, "taskId");
    const userId = getUserId(request);
    const attachment = await auditedMutation(
      (transaction) => taskService.createAttachmentMetadata(
        organizationId,
        projectId,
        taskId,
        userId,
        request.body,
        transaction
      ),
      (result) => ({
        organizationId,
        actorId: userId,
        action: "task.attachment_metadata_added",
        resourceType: "task",
        resourceId: taskId,
        metadata: { projectId, attachmentId: result.id }
      })
    );
    response.status(201).json({
      attachment,
      storageConfigured: true,
      upload: {
        method: "PUT",
        url: `/api/v1/organizations/${encodeURIComponent(organizationId)}/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/attachments/${encodeURIComponent(attachment.id)}/content`
      }
    });
  },

  async uploadAttachment(request: Request, response: Response) {
    const data = request.body;
    if (!Buffer.isBuffer(data)) {
      throw new AppError("Attachment content is required.", 400);
    }
    const attachment = await taskService.getAttachment(
      getParam(request, "organizationId"),
      getParam(request, "projectId"),
      getParam(request, "taskId"),
      getParam(request, "attachmentId")
    );
    const contentType = request.header("content-type")?.split(";")[0]?.trim();
    if (contentType !== attachment.mimeType) {
      throw new AppError("Attachment content type does not match its metadata.", 415);
    }
    if (data.length !== attachment.sizeBytes) {
      throw new AppError("Attachment content size does not match its metadata.", 422);
    }
    await attachmentStorageService.save(attachment.storageKey, data);
    response.status(204).end();
  },

  async downloadAttachment(request: Request, response: Response) {
    const attachment = await taskService.getAttachment(
      getParam(request, "organizationId"),
      getParam(request, "projectId"),
      getParam(request, "taskId"),
      getParam(request, "attachmentId")
    );
    const data = await attachmentStorageService.read(attachment.storageKey);
    response.setHeader("Content-Type", attachment.mimeType);
    response.setHeader("Content-Length", data.length);
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Cache-Control", "private, no-store");
    response.setHeader(
      "Content-Disposition",
      `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(attachment.originalName)}`
    );
    response.status(200).send(data);
  },

  async deleteAttachment(request: Request, response: Response) {
    const organizationId = getParam(request, "organizationId");
    const projectId = getParam(request, "projectId");
    const taskId = getParam(request, "taskId");
    const attachmentId = getParam(request, "attachmentId");
    const userId = getUserId(request);
    const role = getRole(request);
    const storageKey = await auditedMutation(
      (transaction) => taskService.deleteAttachment(
        organizationId,
        projectId,
        taskId,
        attachmentId,
        userId,
        role,
        transaction
      ),
      () => ({
        organizationId,
        actorId: userId,
        action: "task.attachment_metadata_removed",
        resourceType: "task",
        resourceId: taskId,
        metadata: { projectId, attachmentId }
      })
    );
    await attachmentStorageService.remove(storageKey);
    response.status(204).end();
  }
};
