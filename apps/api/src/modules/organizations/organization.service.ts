import type { Prisma } from "../../generated/client.js";
import { AppError } from "../../errors/app-error.js";
import type { CreateOrganizationInput, UpdateOrganizationInput } from "./organization.schemas.js";
import { organizationRepository } from "./organization.repository.js";

export const organizationService = {
  create(input: CreateOrganizationInput, userId: string, transaction?: Prisma.TransactionClient) {
    return organizationRepository.createForOwner(input, userId, transaction);
  },

  listForUser(userId: string) {
    return organizationRepository.findAllForUser(userId);
  },

  async listMembers(organizationId: string) {
    return organizationRepository.findMembers(organizationId);
  },

  async getForUser(organizationId: string, userId: string) {
    const organization = await organizationRepository.findByIdForUser(organizationId, userId);
    if (!organization) {
      throw new AppError("Organization not found.", 404);
    }
    return organization;
  },

  async updateForOwner(
    organizationId: string,
    userId: string,
    input: UpdateOrganizationInput,
    transaction?: Prisma.TransactionClient
  ) {
    const organization = await organizationRepository.updateForOwner(
      organizationId,
      userId,
      input,
      transaction
    );
    if (!organization) {
      throw new AppError("Organization not found.", 404);
    }
    return organization;
  },

  async deleteForOwner(
    organizationId: string,
    userId: string,
    transaction?: Prisma.TransactionClient
  ) {
    const deleted = await organizationRepository.deleteForOwner(organizationId, userId, transaction);
    if (!deleted) {
      throw new AppError("Organization not found.", 404);
    }
  }
};
