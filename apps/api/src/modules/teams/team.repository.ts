import { randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/client.js";
import { TeamMemberRole } from "../../generated/client.js";
import { prisma } from "../../db/prisma.js";
import { AppError } from "../../errors/app-error.js";
import { withTransaction } from "../../db/transaction.js";
import type { AddTeamMemberInput, CreateTeamInput, UpdateTeamInput } from "./team.schemas.js";

const teamSelect = {
  id: true,
  organizationId: true,
  name: true,
  slug: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { members: true } },
  members: {
    select: {
      userId: true,
      role: true,
      user: { select: { name: true } }
    },
    orderBy: { joinedAt: "asc" }
  }
} as const;

function createSlug(name: string) {
  const base = name
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "team";

  return `${base}-${randomUUID().slice(0, 8)}`;
}

export const teamRepository = {
  create(
    organizationId: string,
    userId: string,
    input: CreateTeamInput,
    tx?: Prisma.TransactionClient
  ) {
    return (tx ?? prisma).team.create({
      data: {
        organizationId,
        name: input.name,
        slug: createSlug(input.name),
        members: {
          create: {
            userId,
            role: TeamMemberRole.LEAD
          }
        }
      },
      select: teamSelect
    });
  },

  list(organizationId: string) {
    return prisma.team.findMany({
      where: { organizationId },
      select: teamSelect,
      orderBy: { createdAt: "desc" }
    });
  },

  update(
    organizationId: string,
    teamId: string,
    input: UpdateTeamInput,
    tx?: Prisma.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      const result = await transaction.team.updateMany({
        where: { id: teamId, organizationId },
        data: { name: input.name }
      });
      if (result.count === 0) {
        return null;
      }
      return transaction.team.findFirst({
        where: { id: teamId, organizationId },
        select: teamSelect
      });
    });
  },

  async delete(organizationId: string, teamId: string, tx?: Prisma.TransactionClient) {
    const result = await (tx ?? prisma).team.deleteMany({
      where: { id: teamId, organizationId }
    });
    return result.count > 0;
  },

  addMember(
    organizationId: string,
    teamId: string,
    input: AddTeamMemberInput,
    tx?: Prisma.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      const [team, organizationMembership] = await Promise.all([
        transaction.team.findFirst({
          where: { id: teamId, organizationId },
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

      if (!team) {
        throw new AppError("Team not found.", 404);
      }
      if (!organizationMembership) {
        throw new AppError("User is not a member of this organization.", 404);
      }

      return transaction.teamMembership.upsert({
        where: { teamId_userId: { teamId, userId: input.userId } },
        create: {
          teamId,
          userId: input.userId,
          role: input.role
        },
        update: { role: input.role },
        select: {
          teamId: true,
          userId: true,
          role: true,
          joinedAt: true
        }
      });
    });
  },

  async removeMember(
    organizationId: string,
    teamId: string,
    userId: string,
    tx?: Prisma.TransactionClient
  ) {
    const result = await (tx ?? prisma).teamMembership.deleteMany({
      where: {
        teamId,
        userId,
        team: { organizationId }
      }
    });
    return result.count > 0;
  }
};
