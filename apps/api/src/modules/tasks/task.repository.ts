import { randomUUID } from "node:crypto";
import { OrganizationRole, TaskPriority, TaskStatus } from "../../generated/client.js";
import type { Prisma } from "../../generated/client.js";
import { prisma } from "../../db/prisma.js";
import { AppError } from "../../errors/app-error.js";
import { withTransaction } from "../../db/transaction.js";
import type {
  CreateAttachmentMetadataInput,
  CreateCommentInput,
  CreateTaskInput,
  TaskQuery,
  UpdateTaskInput,
  UpdateTaskStatusInput
} from "./task.schemas.js";

const taskSelect = {
  id: true,
  projectId: true,
  parentId: true,
  assigneeId: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  dueAt: true,
  createdAt: true,
  updatedAt: true,
  assignee: { select: { id: true, name: true, email: true } },
  _count: { select: { subtasks: true, comments: true, attachments: true } }
} as const;

const commentSelect = {
  id: true,
  taskId: true,
  body: true,
  createdAt: true,
  author: { select: { id: true, name: true } }
} as const;

const attachmentSelect = {
  id: true,
  taskId: true,
  originalName: true,
  mimeType: true,
  sizeBytes: true,
  createdAt: true,
  uploadedBy: { select: { id: true, name: true } }
} as const;

type TaskTransaction = Pick<typeof prisma, "project" | "projectMembership" | "task">;

async function validateProjectAndTaskReferences(
  transaction: TaskTransaction,
  organizationId: string,
  projectId: string,
  references: { assigneeId?: string | null; parentId?: string | null }
) {
  const project = await transaction.project.findFirst({
    where: { id: projectId, organizationId },
    select: { id: true }
  });
  if (!project) {
    throw new AppError("Project not found.", 404);
  }

  if (references.assigneeId) {
    const membership = await transaction.projectMembership.findUnique({
      where: { projectId_userId: { projectId, userId: references.assigneeId } },
      select: { userId: true }
    });
    if (!membership) {
      throw new AppError("Assignee must be a member of this project.", 422);
    }
  }

  if (references.parentId) {
    const parent = await transaction.task.findFirst({
      where: {
        id: references.parentId,
        projectId,
        project: { organizationId }
      },
      select: { id: true }
    });
    if (!parent) {
      throw new AppError("Parent task must belong to this project.", 422);
    }
  }
}

export const taskRepository = {
  list(
    organizationId: string,
    projectId: string,
    query: TaskQuery,
    userId: string,
    isTeamMember: boolean
  ) {
    const visibilityFilters = [];
    if (isTeamMember) {
      visibilityFilters.push({
        OR: [{ assigneeId: userId }, { createdById: userId }]
      });
    }
    if (query.search) {
      visibilityFilters.push({
        OR: [{ title: { contains: query.search, mode: "insensitive" as const } }]
      });
    }
    const where = {
      projectId,
      project: { organizationId },
      ...(visibilityFilters.length ? { AND: visibilityFilters } : {}),
      ...(query.status ? { status: query.status as TaskStatus } : {}),
      ...(query.priority ? { priority: query.priority as TaskPriority } : {}),
      ...(query.assigneeId ? { assigneeId: query.assigneeId } : {})
    };

    return prisma.task.findMany({
      where,
      select: taskSelect,
      orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize
    });
  },

  findById(organizationId: string, projectId: string, taskId: string) {
    return prisma.task.findFirst({
      where: { id: taskId, projectId, project: { organizationId } },
      select: {
        ...taskSelect,
        subtasks: { select: taskSelect, orderBy: { createdAt: "asc" } }
      }
    });
  },

  create(
    organizationId: string,
    projectId: string,
    userId: string,
    input: CreateTaskInput,
    tx?: Prisma.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      await validateProjectAndTaskReferences(transaction, organizationId, projectId, input);
      return transaction.task.create({
        data: {
          projectId,
          createdById: userId,
          title: input.title,
          description: input.description,
          status: input.status,
          priority: input.priority,
          assigneeId: input.assigneeId,
          parentId: input.parentId,
          dueAt: input.dueAt ? new Date(input.dueAt) : null
        },
        select: taskSelect
      });
    });
  },

  update(
    organizationId: string,
    projectId: string,
    taskId: string,
    input: UpdateTaskInput,
    tx?: Prisma.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      await validateProjectAndTaskReferences(transaction, organizationId, projectId, input);
      const result = await transaction.task.updateMany({
        where: { id: taskId, projectId, project: { organizationId } },
        data: {
          ...input,
          ...(input.dueAt !== undefined
            ? { dueAt: input.dueAt ? new Date(input.dueAt) : null }
            : {})
        }
      });
      if (result.count === 0) {
        return null;
      }
      return transaction.task.findFirst({
        where: { id: taskId, projectId, project: { organizationId } },
        select: taskSelect
      });
    });
  },

  async updateStatus(
    organizationId: string,
    projectId: string,
    taskId: string,
    userId: string,
    organizationRole: OrganizationRole,
    input: UpdateTaskStatusInput,
    tx?: Prisma.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      const result = await transaction.task.updateMany({
      where: {
        id: taskId,
        projectId,
        project: { organizationId },
        ...(organizationRole === OrganizationRole.TEAM_MEMBER ? { assigneeId: userId } : {})
      },
      data: { status: input.status }
      });
      if (result.count === 0) {
        return null;
      }
      return transaction.task.findFirst({
        where: { id: taskId, projectId, project: { organizationId } },
        select: taskSelect
      });
    });
  },

  async delete(
    organizationId: string,
    projectId: string,
    taskId: string,
    tx?: Prisma.TransactionClient
  ) {
    const result = await (tx ?? prisma).task.deleteMany({
      where: { id: taskId, projectId, project: { organizationId } }
    });
    return result.count > 0;
  },

  listComments(organizationId: string, projectId: string, taskId: string) {
    return prisma.comment.findMany({
      where: { taskId, task: { projectId, project: { organizationId } } },
      select: commentSelect,
      orderBy: { createdAt: "asc" }
    });
  },

  createComment(
    organizationId: string,
    projectId: string,
    taskId: string,
    authorId: string,
    input: CreateCommentInput,
    tx?: Prisma.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      const task = await transaction.task.findFirst({
        where: { id: taskId, projectId, project: { organizationId } },
        select: { id: true }
      });
      if (!task) {
        throw new AppError("Task not found.", 404);
      }
      return transaction.comment.create({
        data: { taskId, authorId, body: input.body },
        select: commentSelect
      });
    });
  },

  listAttachments(organizationId: string, projectId: string, taskId: string) {
    return prisma.attachment.findMany({
      where: { taskId, task: { projectId, project: { organizationId } } },
      select: attachmentSelect,
      orderBy: { createdAt: "desc" }
    });
  },

  findAttachment(
    organizationId: string,
    projectId: string,
    taskId: string,
    attachmentId: string
  ) {
    return prisma.attachment.findFirst({
      where: {
        id: attachmentId,
        taskId,
        task: { projectId, project: { organizationId } }
      },
      select: {
        id: true,
        storageKey: true,
        originalName: true,
        mimeType: true,
        sizeBytes: true
      }
    });
  },

  createAttachmentMetadata(
    organizationId: string,
    projectId: string,
    taskId: string,
    uploadedById: string,
    input: CreateAttachmentMetadataInput,
    tx?: Prisma.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      const task = await transaction.task.findFirst({
        where: { id: taskId, projectId, project: { organizationId } },
        select: { id: true }
      });
      if (!task) {
        throw new AppError("Task not found.", 404);
      }
      const storageKey = `${organizationId}/${projectId}/${taskId}/${randomUUID()}`;
      return transaction.attachment.create({
        data: {
          taskId,
          uploadedById,
          storageKey,
          originalName: input.originalName,
          mimeType: input.mimeType,
          sizeBytes: input.sizeBytes
        },
        select: attachmentSelect
      });
    });
  },

  async deleteAttachment(
    organizationId: string,
    projectId: string,
    taskId: string,
    attachmentId: string,
    userId: string,
    canDeleteAny: boolean,
    tx?: Prisma.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      const where = {
        id: attachmentId,
        taskId,
        task: { projectId, project: { organizationId } },
        ...(!canDeleteAny ? { uploadedById: userId } : {})
      };
      const attachment = await transaction.attachment.findFirst({
        where,
        select: { storageKey: true }
      });
      if (!attachment) {
        return null;
      }
      const result = await transaction.attachment.deleteMany({ where });
      return result.count > 0 ? attachment.storageKey : null;
    });
  }
};
