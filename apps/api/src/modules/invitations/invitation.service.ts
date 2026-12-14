import type { Prisma } from "../../generated/client.js";
import { Prisma as PrismaNamespace } from "../../generated/client.js";
import { AppError } from "../../errors/app-error.js";
import type { AcceptInvitationInput, CreateInvitationInput } from "./invitation.schemas.js";
import { invitationRepository } from "./invitation.repository.js";

export const invitationService = {
  create(
    organizationId: string,
    userId: string,
    input: CreateInvitationInput,
    transaction?: Prisma.TransactionClient
  ) {
    return invitationRepository.create(organizationId, userId, input, transaction).catch((error: unknown) => {
      if (
        error instanceof PrismaNamespace.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new AppError("An active invitation already exists for this email.", 409);
      }
      throw error;
    });
  },

  list(organizationId: string) {
    return invitationRepository.list(organizationId);
  },

  async revoke(
    organizationId: string,
    invitationId: string,
    userId: string,
    transaction?: Prisma.TransactionClient
  ) {
    const revoked = await invitationRepository.revoke(
      organizationId,
      invitationId,
      userId,
      transaction
    );
    if (!revoked) {
      throw new AppError("Pending invitation not found.", 404);
    }
  },

  resend(
    organizationId: string,
    invitationId: string,
    userId: string,
    transaction?: Prisma.TransactionClient
  ) {
    return invitationRepository.resend(
      organizationId,
      invitationId,
      userId,
      transaction
    );
  },

  accept(
    input: AcceptInvitationInput,
    userId: string,
    transaction?: Prisma.TransactionClient
  ) {
    return invitationRepository.accept(input, userId, transaction);
  }
};
