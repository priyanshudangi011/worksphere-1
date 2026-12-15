import jwt from "jsonwebtoken";

export function testAccessToken(secret: string, userId: string, sessionId = `test-session-${userId}`, expiresIn = 900) {
  return jwt.sign({ sid: sessionId }, secret, {
    subject: userId,
    issuer: "worksphere",
    audience: "worksphere-api",
    expiresIn
  });
}

// Route unit tests cover authorization separately. The auth integration suite
// uses real sessions and exercises the production session lookup.
export const activeTestSession = {
  findFirst: async () => ({ id: "active-test-session" })
};
