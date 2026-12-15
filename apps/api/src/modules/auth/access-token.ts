import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";

export const accessTokenLifetimeSeconds = 15 * 60;

const issuer = "worksphere";
const audience = "worksphere-api";

function secret() {
  const value = process.env.JWT_SECRET;
  if (!value || value.length < 32) {
    throw new Error("JWT_SECRET must be configured with at least 32 characters.");
  }
  return value;
}

export function signAccessToken(user: { id: string; platformRole: string }, sessionId: string) {
  return jwt.sign({ sid: sessionId, platformRole: user.platformRole }, secret(), {
    algorithm: "HS256",
    issuer,
    audience,
    subject: user.id,
    jwtid: randomUUID(),
    expiresIn: accessTokenLifetimeSeconds
  });
}

export function readAccessToken(token: string | undefined) {
  if (!token) {
    return null;
  }
  const signingSecret = secret();
  try {
    const claims = jwt.verify(token, signingSecret, { algorithms: ["HS256"], issuer, audience });
    if (typeof claims === "string" || typeof claims.sub !== "string" || !claims.sub ||
      typeof claims.sid !== "string" || !claims.sid || typeof claims.exp !== "number") {
      return null;
    }
    return { userId: claims.sub, sessionId: claims.sid };
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      return null;
    }
    throw error;
  }
}
