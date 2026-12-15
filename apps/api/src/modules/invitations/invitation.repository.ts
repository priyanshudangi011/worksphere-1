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

const invitationLifetimeMs = 7 * 24 * 60 * 60 * 1000;
const resendCooldownMs = 60 * 1000;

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
    const now = new Date();
    await (tx ?? prisma).invitation.updateMany({
      where: {
        organizationId,
        email: input.email,
        status: InvitationStatus.PENDING,
        expiresAt: { lte: now }
      },
      data: { status: InvitationStatus.EXPIRED }
    });
    const invitation = await (tx ?? prisma).invitation.create({
      data: {
        organizationId,
        invitedById,
        email: input.email,
        role: input.role,
        tokenHash: hashToken(token),
        expiresAt: new Date(now.getTime() + invitationLifetimeMs),
        lastSentAt: now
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

  async list(organizationId: string) {
    await prisma.invitation.updateMany({
      where: {
        organizationId,
        status: InvitationStatus.PENDING,
        expiresAt: { lte: new Date() }
      },
      data: { status: InvitationStatus.EXPIRED }
    });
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

  async resend(
    organizationId: string,
    invitationId: string,
    userId: string,
    tx?: Prisma.TransactionClient
  ) {
    const database = tx ?? prisma;
    const now = new Date();
    const ownerScope = {
      organization: {
        memberships: {
          some: { userId, role: OrganizationRole.ORGANIZATION_OWNER }
        }
      }
    } as const;

    const expired = await database.invitation.updateMany({
      where: {
        id: invitationId,
        organizationId,
        status: InvitationStatus.PENDING,
        expiresAt: { lte: now },
        ...ownerScope
      },
      data: { status: InvitationStatus.EXPIRED }
    });
    if (expired.count > 0) {
      return { kind: "expired" as const };
    }

    const existing = await database.invitation.findFirst({
      where: {
        id: invitationId,
        organizationId,
        status: InvitationStatus.PENDING,
        expiresAt: { gt: now },
        ...ownerScope
      },
      select: { id: true, lastSentAt: true }
    });
    if (!existing) {
      throw new AppError("Pending invitation not found.", 404);
    }
    if (existing.lastSentAt && now.getTime() - existing.lastSentAt.getTime() < resendCooldownMs) {
      throw new AppError("Please wait before resending this invitation.", 429);
    }

    const token = randomBytes(32).toString("base64url");
    const resent = await database.invitation.updateMany({
      where: {
        id: invitationId,
        organizationId,
        status: InvitationStatus.PENDING,
        expiresAt: { gt: now },
        OR: [
          { lastSentAt: null },
          { lastSentAt: { lte: new Date(now.getTime() - resendCooldownMs) } }
        ],
        ...ownerScope
      },
      data: {
        tokenHash: hashToken(token),
        expiresAt: new Date(now.getTime() + invitationLifetimeMs),
        lastSentAt: now
      }
    });
    if (resent.count === 0) {
      const current = await database.invitation.findFirst({
        where: {
          id: invitationId,
          organizationId,
          status: InvitationStatus.PENDING,
          ...ownerScope
        },
        select: { id: true }
      });
      if (!current) {
        throw new AppError("Pending invitation not found.", 404);
      }
      throw new AppError("Please wait before resending this invitation.", 429);
    }

    const invitation = await database.invitation.findUnique({
      where: { id: invitationId },
      select: {
        ...invitationSelect,
        organization: { select: { name: true } }
      }
    });
    if (!invitation) {
      throw new AppError("Pending invitation not found.", 404);
    }
    return {
      kind: "resent" as const,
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

  async accept(
    input: AcceptInvitationInput,
    userId: string,
    tx?: Prisma.TransactionClient
  ) {
    return withTransaction(tx, async (transaction) => {
      const tokenHash = hashToken(input.token);
      const invitation = await transaction.invitation.findUnique({
        where: { tokenHash },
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

      if (!invitation || (invitation.status !== InvitationStatus.PENDING &&
        invitation.status !== InvitationStatus.EXPIRED)) {
        throw new AppError("Invitation is invalid or unavailable.", 404);
      }

      const user = await transaction.user.findUnique({
        where: { id: userId },
        select: { email: true }
      });
      if (!user || user.email.toLowerCase() !== invitation.email.toLowerCase()) {
        throw new AppError("Invitation is invalid or unavailable.", 404);
      }

      if (invitation.status === InvitationStatus.EXPIRED) {
        throw new AppError("Invitation has expired.", 410);
      }
      if (invitation.expiresAt <= new Date()) {
        const expired = await transaction.invitation.updateMany({
          where: {
            id: invitation.id,
            tokenHash,
            status: InvitationStatus.PENDING,
            expiresAt: { lte: new Date() }
          },
          data: { status: InvitationStatus.EXPIRED }
        });
        if (expired.count === 0) {
          throw new AppError("Invitation is invalid or unavailable.", 404);
        }
        return {
          kind: "expired" as const,
          invitationId: invitation.id,
          organizationId: invitation.organizationId
        };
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
          tokenHash,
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
        kind: "accepted" as const,
        organization: invitation.organization,
        role: invitation.role
      };
    });
  }
};
