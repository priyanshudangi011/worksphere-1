import { AppError } from "../../errors/app-error.js";
import type { Prisma } from "../../generated/client.js";
import { taskRepository } from "./task.repository.js";
import type {
  CreateAttachmentMetadataInput,
  CreateCommentInput,
  CreateTaskInput,
  ParentCandidatesQuery,
  TaskQuery,
  UpdateTaskInput,
  UpdateTaskStatusInput
} from "./task.schemas.js";
import { OrganizationRole } from "../../generated/client.js";

export const taskService = {
  list(
    organizationId: string,
    projectId: string,
    query: TaskQuery,
    userId: string,
    role: OrganizationRole
  ) {
    return taskRepository.list(
      organizationId,
      projectId,
      query,
      userId,
      role === OrganizationRole.TEAM_MEMBER
    );
  },

  async get(organizationId: string, projectId: string, taskId: string, userId: string, role: OrganizationRole) {
    const task = await taskRepository.findById(
      organizationId, projectId, taskId, role === OrganizationRole.TEAM_MEMBER ? userId : undefined
    );
    if (!task) {
      throw new AppError("Task not found.", 404);
    }
    return task;
  },

  parentCandidates(organizationId: string, projectId: string, taskId: string, query: ParentCandidatesQuery) {
    return taskRepository.parentCandidates(organizationId, projectId, taskId, query);
  },

  create(
    organizationId: string,
    projectId: string,
    userId: string,
    input: CreateTaskInput,
    transaction?: Prisma.TransactionClient
  ) {
    return taskRepository.create(organizationId, projectId, userId, input, transaction);
  },

  async update(
    organizationId: string,
    projectId: string,
    taskId: string,
    input: UpdateTaskInput,
    transaction?: Prisma.TransactionClient
  ) {
    const task = await taskRepository.update(organizationId, projectId, taskId, input, transaction);
    if (!task) {
      throw new AppError("Task not found.", 404);
    }
    return task;
  },

  async updateStatus(
    organizationId: string,
    projectId: string,
    taskId: string,
    userId: string,
    role: OrganizationRole,
    input: UpdateTaskStatusInput,
    transaction?: Prisma.TransactionClient
  ) {
    const task = await taskRepository.updateStatus(
      organizationId,
      projectId,
      taskId,
      userId,
      role,
      input,
      transaction
    );
    if (!task) {
      throw new AppError("Task not found or not assigned to you.", 404);
    }
    return task;
  },

  async delete(
    organizationId: string,
    projectId: string,
    taskId: string,
    transaction?: Prisma.TransactionClient
  ) {
    const deleted = await taskRepository.delete(organizationId, projectId, taskId, transaction);
    if (!deleted) {
      throw new AppError("Task not found.", 404);
    }
  },

  listComments(organizationId: string, projectId: string, taskId: string) {
    return taskRepository.listComments(organizationId, projectId, taskId);
  },

  createComment(
    organizationId: string,
    projectId: string,
    taskId: string,
    authorId: string,
    input: CreateCommentInput,
    transaction?: Prisma.TransactionClient
  ) {
    return taskRepository.createComment(
      organizationId,
      projectId,
      taskId,
      authorId,
      input,
      transaction
    );
  },

  listAttachments(organizationId: string, projectId: string, taskId: string) {
    return taskRepository.listAttachments(organizationId, projectId, taskId);
  },

  async getAttachment(
    organizationId: string,
    projectId: string,
    taskId: string,
    attachmentId: string
  ) {
    const attachment = await taskRepository.findAttachment(
      organizationId,
      projectId,
      taskId,
      attachmentId
    );
    if (!attachment) {
      throw new AppError("Attachment not found.", 404);
    }
    return attachment;
  },

  createAttachmentMetadata(
    organizationId: string,
    projectId: string,
    taskId: string,
    uploadedById: string,
    input: CreateAttachmentMetadataInput,
    transaction?: Prisma.TransactionClient
  ) {
    return taskRepository.createAttachmentMetadata(
      organizationId,
      projectId,
      taskId,
      uploadedById,
      input,
      transaction
    );
  },

  async deleteAttachment(
    organizationId: string,
    projectId: string,
    taskId: string,
    attachmentId: string,
    userId: string,
    role: OrganizationRole,
    transaction?: Prisma.TransactionClient
  ) {
    const canDeleteAny =
      role === OrganizationRole.ORGANIZATION_OWNER ||
      role === OrganizationRole.PROJECT_MANAGER;
    const deleted = await taskRepository.deleteAttachment(
      organizationId,
      projectId,
      taskId,
      attachmentId,
      userId,
      canDeleteAny,
      transaction
    );
    if (!deleted) {
      throw new AppError("Attachment not found.", 404);
    }
    return deleted;
  }
};
