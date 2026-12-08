import type { Prisma } from "../../generated/client.js";
import { AppError } from "../../errors/app-error.js";
import type { AddTeamMemberInput, CreateTeamInput, UpdateTeamInput } from "./team.schemas.js";
import { teamRepository } from "./team.repository.js";

export const teamService = {
  create(
    organizationId: string,
    userId: string,
    input: CreateTeamInput,
    transaction?: Prisma.TransactionClient
  ) {
    return teamRepository.create(organizationId, userId, input, transaction);
  },

  list(organizationId: string) {
    return teamRepository.list(organizationId);
  },

  async update(
    organizationId: string,
    teamId: string,
    input: UpdateTeamInput,
    transaction?: Prisma.TransactionClient
  ) {
    const team = await teamRepository.update(organizationId, teamId, input, transaction);
    if (!team) {
      throw new AppError("Team not found.", 404);
    }
    return team;
  },

  async delete(
    organizationId: string,
    teamId: string,
    transaction?: Prisma.TransactionClient
  ) {
    const deleted = await teamRepository.delete(organizationId, teamId, transaction);
    if (!deleted) {
      throw new AppError("Team not found.", 404);
    }
  },

  addMember(
    organizationId: string,
    teamId: string,
    input: AddTeamMemberInput,
    transaction?: Prisma.TransactionClient
  ) {
    return teamRepository.addMember(organizationId, teamId, input, transaction);
  },

  async removeMember(
    organizationId: string,
    teamId: string,
    userId: string,
    transaction?: Prisma.TransactionClient
  ) {
    const removed = await teamRepository.removeMember(organizationId, teamId, userId, transaction);
    if (!removed) {
      throw new AppError("Team member not found.", 404);
    }
  }
};
