import { ProjectMemberRole } from "../../generated/client.js";
import type { Prisma } from "../../generated/client.js";
import { prisma } from "../../db/prisma.js";
import { AppError } from "../../errors/app-error.js";
import { withTransaction } from "../../db/transaction.js";
import type {
  AddProjectMemberInput,
  CreateMilestoneInput,
  CreateProjectInput,
  ProjectQuery,
  UpdateMilestoneInput,
  UpdateProjectInput
} from "./project.schemas.js";

const projectSelect = {
  id: true,
  organizationId: true,
  name: true,
  description: true,
  status: true,
  startsAt: true,
  dueAt: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { tasks: true, milestones: true, members: true } }
} as const;

const milestoneSelect = {
  id: true,
  projectId: true,
  title: true,
  description: true,
  status: true,
  dueAt: true,
  createdAt: true,
  updatedAt: true
} as const;

const projectOrders = {
  recent: { createdAt: "desc" }, name: { name: "asc" }, due: { dueAt: "asc" }
} satisfies Record<ProjectQuery["sort"], Prisma.ProjectOrderByWithRelationInput>;

export const projectRepository = {
  create(
    organizationId: string,
    userId: string,
    input: CreateProjectInput,
    tx?: Prisma.TransactionClient
  ) {
    return (tx ?? prisma).project.create({
      data: {
        organizationId,
        name: input.name,
        description: input.description,
        status: input.status,
        startsAt: input.startsAt ? new Date(input.startsAt) : null,
        dueAt: input.dueAt ? new Date(input.dueAt) : null,
        members: {
          create: {
            userId,
            role: ProjectMemberRole.PROJECT_MANAGER
          }
        }
      },
      select: projectSelect
    });
  },

  list(organizationId: string, userId: string, isTeamMember: boolean, query?: ProjectQuery) {
    return prisma.project.findMany({
      where: {
        organizationId,
        ...(isTeamMember ? { members: { some: { userId } } } : {}),
        ...(query?.status ? { status: query.status } : {}),
        ...(query?.search ? { OR: [
          { name: { contains: query.search, mode: "insensitive" } },
          { description: { contains: query.search, mode: "insensitive" } }
        ] } : {})
      },
      select: projectSelect,
      orderBy: [projectOrders[query?.sort ?? "recent"], { id: "asc" }],
      ...(query ? { skip: (query.page - 1) * query.pageSize, take: query.pageSize + 1 } : {})
    });
  },

  findById(organizationId: string, projectId: string) {
    return prisma.project.findFirst({
      where: { id: projectId, organizationId },
      select: projectSelect
    });
  },

  listMembers(organizationId: string, projectId: string) {
    return prisma.projectMembership.findMany({
      where: { projectId, project: { organizationId } },
      select: {
        userId: true,
        role: true,
        user: { select: { name: true, email: true } }
      },
      orderBy: { user: { name: "asc" } }
    });
  },

  update(
    organizationId: string,
    projectId: string,
    input: UpdateProjectInput,
    tx?: Prisma.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      const result = await transaction.project.updateMany({
        where: { id: projectId, organizationId },
        data: {
          ...input,
          ...(input.startsAt !== undefined
            ? { startsAt: input.startsAt ? new Date(input.startsAt) : null }
            : {}),
          ...(input.dueAt !== undefined
            ? { dueAt: input.dueAt ? new Date(input.dueAt) : null }
            : {})
        }
      });
      if (result.count === 0) {
        return null;
      }
      return transaction.project.findFirst({
        where: { id: projectId, organizationId },
        select: projectSelect
      });
    });
  },

  async delete(organizationId: string, projectId: string, tx?: Prisma.TransactionClient) {
    const result = await (tx ?? prisma).project.deleteMany({
      where: { id: projectId, organizationId }
    });
    return result.count > 0;
  },

  addMember(
    organizationId: string,
    projectId: string,
    input: AddProjectMemberInput,
    tx?: Prisma.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      const [project, organizationMembership] = await Promise.all([
        transaction.project.findFirst({
          where: { id: projectId, organizationId },
          select: { id: true }
        }),
        transaction.organizationMembership.findUnique({
          where: {
            organizationId_userId: {
              organizationId,
              userId: input.userId
            }
          },
          select: { userId: true }
        })
      ]);
      if (!project) {
        throw new AppError("Project not found.", 404);
      }
      if (!organizationMembership) {
        throw new AppError("User is not a member of this organization.", 404);
      }

      return transaction.projectMembership.upsert({
        where: { projectId_userId: { projectId, userId: input.userId } },
        create: {
          projectId,
          userId: input.userId,
          role: input.role
        },
        update: { role: input.role },
        select: { projectId: true, userId: true, role: true, joinedAt: true }
      });
    });
  },

  async removeMember(
    organizationId: string,
    projectId: string,
    userId: string,
    tx?: Prisma.TransactionClient
  ) {
    const result = await (tx ?? prisma).projectMembership.deleteMany({
      where: {
        projectId,
        userId,
        project: { organizationId }
      }
    });
    return result.count > 0;
  },

  listMilestones(organizationId: string, projectId: string) {
    return prisma.milestone.findMany({
      where: { projectId, project: { organizationId } },
      select: milestoneSelect,
      orderBy: { dueAt: "asc" }
    });
  },

  createMilestone(
    organizationId: string,
    projectId: string,
    input: CreateMilestoneInput,
    tx?: Prisma.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      const project = await transaction.project.findFirst({
        where: { id: projectId, organizationId },
        select: { id: true }
      });
      if (!project) {
        throw new AppError("Project not found.", 404);
      }
      return transaction.milestone.create({
        data: {
          projectId,
          title: input.title,
          description: input.description,
          status: input.status,
          dueAt: input.dueAt ? new Date(input.dueAt) : null
        },
        select: milestoneSelect
      });
    });
  },

  updateMilestone(
    organizationId: string,
    projectId: string,
    milestoneId: string,
    input: UpdateMilestoneInput,
    tx?: Prisma.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      const result = await transaction.milestone.updateMany({
        where: { id: milestoneId, projectId, project: { organizationId } },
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
      return transaction.milestone.findFirst({
        where: { id: milestoneId, projectId, project: { organizationId } },
        select: milestoneSelect
      });
    });
  },

  async deleteMilestone(
    organizationId: string,
    projectId: string,
    milestoneId: string,
    tx?: Prisma.TransactionClient
  ) {
    const result = await (tx ?? prisma).milestone.deleteMany({
      where: { id: milestoneId, projectId, project: { organizationId } }
    });
    return result.count > 0;
  }
};
