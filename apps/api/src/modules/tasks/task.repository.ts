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
  ParentCandidatesQuery,
  TaskQuery,
  UpdateTaskInput,
  UpdateTaskStatusInput
} from "./task.schemas.js";

const taskSelect = {
  id: true,
  projectId: true,
  parentId: true,
  assigneeId: true,
  createdById: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  dueAt: true,
  createdAt: true,
  updatedAt: true,
  version: true,
  assignee: { select: { id: true, name: true, email: true } },
  _count: { select: { subtasks: true, comments: true, attachments: true } }
} as const;

export type TaskRecord = Prisma.TaskGetPayload<{ select: typeof taskSelect }>;

function visibleTaskSelect(projectId: string, memberId?: string) {
  return {
    ...taskSelect,
    _count: { select: {
      ...taskSelect._count.select,
      subtasks: { where: { projectId, ...memberVisibility(memberId) } }
    } }
  } satisfies Prisma.TaskSelect;
}

function memberVisibility(memberId?: string): Prisma.TaskWhereInput {
  return memberId ? { OR: [{ assigneeId: memberId }, { createdById: memberId }] } : {};
}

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
const staleTaskMessage = "This task changed since you loaded it. Reload the task and review your changes.";
const taskOrders = {
  due: [{ dueAt: "asc" }, { createdAt: "desc" }],
  recent: [{ createdAt: "desc" }],
  title: [{ title: "asc" }],
  priority: [{ priority: "desc" }]
} satisfies Record<TaskQuery["sort"], Prisma.TaskOrderByWithRelationInput[]>;

async function updateVersionedTask(
  transaction: TaskTransaction,
  where: Prisma.TaskWhereInput,
  version: number,
  data: Prisma.TaskUncheckedUpdateManyInput,
  validate?: () => Promise<void>,
  select: typeof taskSelect | ReturnType<typeof visibleTaskSelect> = taskSelect
) {
  const before = await transaction.task.findFirst({ where, select });
  if (!before) {
    return null;
  }
  if (before.version !== version) {
    throw new AppError(staleTaskMessage, 409);
  }

  await validate?.();
  const { count } = await transaction.task.updateMany({
    where: { ...where, version },
    data: { ...data, version: { increment: 1 } }
  });
  if (count === 0) {
    // Recheck visibility after a concurrent edit or deletion.
    if (!await transaction.task.findFirst({ where, select: { id: true } })) {
      return null;
    }
    throw new AppError(staleTaskMessage, 409);
  }

  const after = await transaction.task.findUniqueOrThrow({
    where: { id: before.id },
    select
  });
  return { before, after };
}

async function validateReparenting(transaction: Prisma.TransactionClient, projectId: string, taskId: string, parentId: string) {
  const ancestors = await transaction.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE ancestors AS (
      SELECT id, "parentId" FROM "Task" WHERE id = ${parentId} AND "projectId" = ${projectId}
      UNION
      SELECT parent.id, parent."parentId" FROM "Task" parent
      JOIN ancestors child ON parent.id = child."parentId"
      WHERE parent."projectId" = ${projectId}
    )
    SELECT id FROM ancestors WHERE id = ${taskId}
  `;
  if (ancestors.length) {
    throw new AppError("Parent task cannot be the task itself or one of its descendants.", 422);
  }
}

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
    const memberId = isTeamMember ? userId : undefined;
    const where = {
      projectId,
      project: { organizationId },
      ...memberVisibility(memberId),
      ...(query.search ? { AND: [{ OR: [
        { title: { contains: query.search, mode: "insensitive" as const } },
        { description: { contains: query.search, mode: "insensitive" as const } }
      ] }] } : {}),
      ...(query.status ? { status: query.status as TaskStatus } : {}),
      ...(query.priority ? { priority: query.priority as TaskPriority } : {}),
      ...(query.unassigned ? { assigneeId: null } : query.assigneeId ? { assigneeId: query.assigneeId } : {})
    };

    return prisma.task.findMany({
      where,
      select: visibleTaskSelect(projectId, memberId),
      orderBy: [...taskOrders[query.sort], { id: "asc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize + 1
    });
  },

  findById(organizationId: string, projectId: string, taskId: string, memberId?: string) {
    const visibility = memberVisibility(memberId);
    const select = visibleTaskSelect(projectId, memberId);
    return prisma.task.findFirst({
      where: { id: taskId, projectId, project: { organizationId }, ...visibility },
      select: {
        ...select,
        subtasks: { where: { projectId, ...visibility }, select, orderBy: { createdAt: "asc" } }
      }
    });
  },

  parentCandidates(organizationId: string, projectId: string, taskId: string, query: ParentCandidatesQuery) {
    return prisma.$queryRaw<{ id: string; title: string }[]>`
      WITH RECURSIVE blocked(id) AS (
        SELECT id FROM "Task" WHERE id = ${taskId} AND "projectId" = ${projectId}
        UNION
        SELECT child.id FROM "Task" child JOIN blocked ON child."parentId" = blocked.id
        WHERE child."projectId" = ${projectId}
      )
      SELECT task.id, task.title
      FROM "Task" task JOIN "Project" project ON task."projectId" = project.id
      WHERE project.id = ${projectId} AND project."organizationId" = ${organizationId}
        AND NOT EXISTS (SELECT 1 FROM blocked WHERE blocked.id = task.id)
        AND strpos(lower(task.title), lower(${query.search})) > 0
      ORDER BY task.title, task.id
      LIMIT ${query.pageSize + 1} OFFSET ${(query.page - 1) * query.pageSize}
    `;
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
      const { version, dueAt, ...changes } = input;
      if (changes.parentId !== undefined) {
        // Competing hierarchy edits in this project must validate against the last committed tree.
        await transaction.$queryRaw`
          SELECT id FROM "Project" WHERE id = ${projectId} AND "organizationId" = ${organizationId} FOR NO KEY UPDATE
        `;
      }
      return updateVersionedTask(
        transaction,
        { id: taskId, projectId, project: { organizationId } },
        version,
        { ...changes, ...(dueAt === undefined ? {} : { dueAt: dueAt ? new Date(dueAt) : null }) },
        async () => {
          await validateProjectAndTaskReferences(transaction, organizationId, projectId, changes);
          if (changes.parentId) {
            await validateReparenting(transaction, projectId, taskId, changes.parentId);
          }
        }
      );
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
    return withTransaction(tx, (transaction) => updateVersionedTask(
      transaction,
      {
        id: taskId,
        projectId,
        project: { organizationId },
        ...(organizationRole === OrganizationRole.TEAM_MEMBER ? { assigneeId: userId } : {})
      },
      input.version,
      { status: input.status },
      undefined,
      visibleTaskSelect(projectId, organizationRole === OrganizationRole.TEAM_MEMBER ? userId : undefined)
    ));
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
        uploadedById: true,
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
