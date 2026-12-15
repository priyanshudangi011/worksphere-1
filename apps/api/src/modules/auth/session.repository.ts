import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../../db/prisma.js";
import type { Prisma } from "../../generated/client.js";
import { signAccessToken } from "./access-token.js";

const sessionLifetimeMs = 14 * 24 * 60 * 60 * 1000;
const refreshTokenPattern = /^[A-Za-z0-9_-]{43}$/;

function hash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function issueCredentials(user: { id: string; platformRole: string }, sessionId: string, expiresAt: Date, refreshToken: string) {
  return { accessToken: signAccessToken(user, sessionId), refreshToken, expiresAt };
}

export const sessionRepository = {
  async create(user: { id: string; platformRole: string }, transaction: Prisma.TransactionClient) {
    const refreshToken = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + sessionLifetimeMs);
    const session = await transaction.authSession.create({
      data: { userId: user.id, expiresAt, refreshTokens: { create: { tokenHash: hash(refreshToken) } } },
      select: { id: true }
    });
    return issueCredentials(user, session.id, expiresAt, refreshToken);
  },

  async isActive(identity: { userId: string; sessionId: string }) {
    const session = await prisma.authSession.findFirst({
      where: { id: identity.sessionId, userId: identity.userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true }
    });
    return Boolean(session);
  },

  async rotate(presentedToken: string | undefined) {
    if (!presentedToken || !refreshTokenPattern.test(presentedToken)) {
      return null;
    }
    const tokenHash = hash(presentedToken);
    return prisma.$transaction(async (transaction) => {
      const token = await transaction.authRefreshToken.findUnique({
        where: { tokenHash },
        select: { sessionId: true }
      });
      if (!token) {
        return null;
      }

      // Serialize rotations and revocation for the entire family, including replays of older tokens.
      const locked = await transaction.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "AuthSession" WHERE "id" = ${token.sessionId} FOR UPDATE
      `;
      if (locked.length === 0) {
        return null;
      }

      const current = await transaction.authRefreshToken.findUnique({
        where: { tokenHash },
        select: {
          consumedAt: true,
          session: { select: { revokedAt: true, expiresAt: true, user: { select: { id: true, platformRole: true } } } }
        }
      });
      const now = new Date();
      if (!current || current.session.revokedAt || current.session.expiresAt <= now) {
        return null;
      }
      if (current.consumedAt) {
        await transaction.authSession.update({ where: { id: token.sessionId }, data: { revokedAt: now } });
        // Return normally so that reuse revocation commits before the controller returns 401.
        return null;
      }

      const refreshToken = randomBytes(32).toString("base64url");
      await transaction.authRefreshToken.update({ where: { tokenHash }, data: { consumedAt: now } });
      await transaction.authRefreshToken.create({ data: { sessionId: token.sessionId, tokenHash: hash(refreshToken) } });
      return issueCredentials(current.session.user, token.sessionId, current.session.expiresAt, refreshToken);
    }, { isolationLevel: "ReadCommitted" });
  },

  async revoke(identity: { userId: string; sessionId: string } | null, refreshToken: string | undefined) {
    const byAccessToken = identity ? [{ id: identity.sessionId, userId: identity.userId }] : [];
    const byRefreshToken = refreshToken && refreshTokenPattern.test(refreshToken)
      ? [{ refreshTokens: { some: { tokenHash: hash(refreshToken) } } }]
      : [];
    if (!byAccessToken.length && !byRefreshToken.length) {
      return;
    }
    await prisma.authSession.updateMany({
      where: { revokedAt: null, OR: [...byAccessToken, ...byRefreshToken] },
      data: { revokedAt: new Date() }
    });
  }
};
