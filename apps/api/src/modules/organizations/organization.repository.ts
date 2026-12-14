import { randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/client.js";
import { OrganizationRole } from "../../generated/client.js";
import { prisma } from "../../db/prisma.js";
import { withTransaction } from "../../db/transaction.js";
import type { CreateOrganizationInput, UpdateOrganizationInput } from "./organization.schemas.js";

const organizationSelect = {
  id: true,
  name: true,
  slug: true,
  createdAt: true,
  updatedAt: true
} as const;

function createSlug(name: string) {
  const base = name
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "organization";

  return `${base}-${randomUUID().slice(0, 8)}`;
}

export const organizationRepository = {
  createForOwner(input: CreateOrganizationInput, userId: string, tx?: Prisma.TransactionClient) {
    return withTransaction(tx, async (transaction) => {
      const organization = await transaction.organization.create({
        data: { name: input.name, slug: createSlug(input.name) },
        select: organizationSelect
      });

      await transaction.organizationMembership.create({
        data: {
          organizationId: organization.id,
          userId,
          role: OrganizationRole.ORGANIZATION_OWNER
        }
      });

      return organization;
    });
  },

  findAllForUser(userId: string) {
    return prisma.organization.findMany({
      where: { memberships: { some: { userId } } },
      select: organizationSelect,
      orderBy: { createdAt: "desc" }
    });
  },

  findByIdForUser(organizationId: string, userId: string) {
    return prisma.organization.findFirst({
      where: {
        id: organizationId,
        memberships: { some: { userId } }
      },
      select: organizationSelect
    });
  },

  findMembers(organizationId: string) {
    return prisma.organizationMembership.findMany({
      where: { organizationId },
      select: {
        userId: true,
        role: true,
        user: { select: { name: true, email: true } }
      },
      orderBy: { user: { name: "asc" } }
    });
  },

  removeMember(
    organizationId: string,
    userId: string,
    tx?: Prisma.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      const deleted = await transaction.organizationMembership.deleteMany({
        where: {
          organizationId,
          userId,
          role: { not: OrganizationRole.ORGANIZATION_OWNER }
        }
      });

      if (deleted.count === 0) {
        const membership = await transaction.organizationMembership.findUnique({
          where: { organizationId_userId: { organizationId, userId } },
          select: { role: true }
        });
        return membership ? { status: "owner" as const } : { status: "not_found" as const };
      }

      await transaction.projectMembership.deleteMany({
        where: { userId, project: { organizationId } }
      });
      await transaction.teamMembership.deleteMany({
        where: { userId, team: { organizationId } }
      });
      await transaction.task.updateMany({
        where: { assigneeId: userId, project: { organizationId } },
        data: { assigneeId: null, version: { increment: 1 } }
      });

      return { status: "removed" as const };
    });
  },

  updateForOwner(
    organizationId: string,
    userId: string,
    input: UpdateOrganizationInput,
    tx?: Prisma.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      const result = await transaction.organization.updateMany({
        where: {
          id: organizationId,
          memberships: {
            some: { userId, role: OrganizationRole.ORGANIZATION_OWNER }
          }
        },
        data: { name: input.name }
      });

      if (result.count === 0) {
        return null;
      }

      return transaction.organization.findFirst({
        where: {
          id: organizationId,
          memberships: { some: { userId } }
        },
        select: organizationSelect
      });
    });
  },

  async deleteForOwner(organizationId: string, userId: string, tx?: Prisma.TransactionClient) {
    const result = await (tx ?? prisma).organization.deleteMany({
      where: {
        id: organizationId,
        memberships: {
          some: { userId, role: OrganizationRole.ORGANIZATION_OWNER }
        }
      }
    });

    return result.count > 0;
  }
};
