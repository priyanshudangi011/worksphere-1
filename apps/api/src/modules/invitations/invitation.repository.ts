import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "../../generated/client.js";
import { InvitationStatus, OrganizationRole } from "../../generated/client.js";
import { prisma } from "../../db/prisma.js";
import { AppError } from "../../errors/app-error.js";
import { withTransaction } from "../../db/transaction.js";
import type { AcceptInvitationInput, CreateInvitationInput } from "./invitation.schemas.js";

const invitationSelect = {
  id: true,
  email: true,
  role: true,
  status: true,
  expiresAt: true,
  organizationId: true,
  createdAt: true
} as const;

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export const invitationRepository = {
  async create(
    organizationId: string,
    invitedById: string,
    input: CreateInvitationInput,
    tx?: Prisma.TransactionClient
  ) {
    const token = randomBytes(32).toString("base64url");
    const invitation = await (tx ?? prisma).invitation.create({
      data: {
        organizationId,
        invitedById,
        email: input.email,
        role: input.role,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
      },
      select: {
        ...invitationSelect,
        organization: { select: { name: true } }
      }
    });

    return {
      invitation: {
        id: invitation.id,
        email: invitation.email,
        role: invitation.role,
        status: invitation.status,
        expiresAt: invitation.expiresAt,
        organizationId: invitation.organizationId,
        createdAt: invitation.createdAt
      },
      organizationName: invitation.organization.name,
      token
    };
  },

  list(organizationId: string) {
    return prisma.invitation.findMany({
      where: { organizationId },
      select: invitationSelect,
      orderBy: { createdAt: "desc" }
    });
  },

  async revoke(
    organizationId: string,
    invitationId: string,
    userId: string,
    tx?: Prisma.TransactionClient
  ) {
    const result = await (tx ?? prisma).invitation.updateMany({
      where: {
        id: invitationId,
        organizationId,
        status: InvitationStatus.PENDING,
        organization: {
          memberships: {
            some: { userId, role: OrganizationRole.ORGANIZATION_OWNER }
          }
        }
      },
      data: { status: InvitationStatus.REVOKED }
    });
    return result.count > 0;
  },

  async accept(
    input: AcceptInvitationInput,
    userId: string,
    tx?: Prisma.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      const invitation = await transaction.invitation.findUnique({
        where: { tokenHash: hashToken(input.token) },
        select: {
          id: true,
          email: true,
          role: true,
          status: true,
          expiresAt: true,
          organizationId: true,
          organization: { select: { id: true, name: true, slug: true } }
        }
      });

      if (!invitation || invitation.status !== InvitationStatus.PENDING) {
        throw new AppError("Invitation is invalid or unavailable.", 404);
      }
      if (invitation.expiresAt <= new Date()) {
        throw new AppError("Invitation has expired.", 410);
      }

      const user = await transaction.user.findUnique({
        where: { id: userId },
        select: { email: true }
      });
      if (!user || user.email.toLowerCase() !== invitation.email.toLowerCase()) {
        throw new AppError("Invitation is invalid or unavailable.", 404);
      }

      const membership = await transaction.organizationMembership.findUnique({
        where: {
          organizationId_userId: {
            organizationId: invitation.organizationId,
            userId
          }
        },
        select: { userId: true }
      });
      if (membership) {
        throw new AppError("You already belong to this organization.", 409);
      }

      const claimedInvitation = await transaction.invitation.updateMany({
        where: {
          id: invitation.id,
          status: InvitationStatus.PENDING,
          expiresAt: { gt: new Date() }
        },
        data: { status: InvitationStatus.ACCEPTED }
      });
      if (claimedInvitation.count === 0) {
        throw new AppError("Invitation is invalid or unavailable.", 404);
      }

      await transaction.organizationMembership.create({
        data: {
          organizationId: invitation.organizationId,
          userId,
          role: invitation.role
        }
      });

      return {
        organization: invitation.organization,
        role: invitation.role
      };
    });
  }
};
