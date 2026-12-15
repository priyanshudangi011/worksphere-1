import { createHash, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import type { Express } from "express";
import jwt, { type JwtPayload } from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { prisma as database } from "../../db/prisma.js";
import { testAccessToken } from "../../test/auth-fixtures.js";

const databaseUrl = process.env.AUTH_LIFECYCLE_TEST_DATABASE_URL;
const secret = "worksphere-local-auth-regression-secret";
const password = "auth-regression-password";

describe.skipIf(!databaseUrl)("authentication lifecycle on PostgreSQL", () => {
  let prisma: typeof database;
  let app: Express;
  let email: string;
  let userId: string;

  beforeAll(async () => {
    const url = new URL(databaseUrl!);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      !["/worksphere_auth_test", "/worksphere_task_test"].includes(url.pathname)) {
      throw new Error("Use a migrated disposable localhost database named worksphere_auth_test or worksphere_task_test.");
    }
    vi.stubEnv("DATABASE_URL", databaseUrl);
    vi.stubEnv("JWT_SECRET", secret);
    vi.stubEnv("WEB_ORIGIN", "https://worksphere.example.test");
    ({ prisma } = await import("../../db/prisma.js"));
    ({ app } = await import("../../app.js"));
    email = `existing-${randomUUID()}@example.test`;
    const user = await prisma.user.create({
      data: { email, name: "Existing user", passwordHash: await bcrypt.hash(password, 4) }
    });
    userId = user.id;
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await prisma?.$disconnect();
  });

  function credentials(response: request.Response) {
    const cookies = response.headers["set-cookie"] as unknown as string[];
    const value = (name: string) => cookies.find((cookie) => cookie.startsWith(`${name}=`))!
      .split(";")[0].slice(name.length + 1);
    const access = value("worksphere_access");
    const refresh = value("worksphere_refresh");
    const claims = jwt.decode(access) as JwtPayload;
    expect(claims.exp! - claims.iat!).toBe(900);
    expect(refresh).toMatch(/^[A-Za-z0-9_-]{43}$/);
    return { access, refresh, sessionId: claims.sid as string };
  }

  async function login() {
    const response = await request(app).post("/api/v1/auth/login").send({ email, password });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ user: { id: userId, name: "Existing user", email, platformRole: "USER" } });
    return credentials(response);
  }

  function refresh(token: string) {
    return request(app).post("/api/v1/auth/refresh").set("Cookie", `worksphere_refresh=${token}`);
  }

  function me(access: string, asCookie = false) {
    const lookup = request(app).get("/api/v1/auth/me");
    return asCookie
      ? lookup.set("Cookie", `worksphere_access=${access}`)
      : lookup.set("Authorization", `Bearer ${access}`);
  }

  it("registers and starts a working session without returning credentials in JSON", async () => {
    const newEmail = `registered-${randomUUID()}@example.test`;
    const response = await request(app).post("/api/v1/auth/register").send({ name: "New user", email: newEmail, password });
    expect(response.status).toBe(201);
    expect(response.body).toEqual({ user: {
      id: expect.any(String), email: newEmail, name: "New user", platformRole: "USER"
    } });
    expect((await me(credentials(response).access, true)).status).toBe(200);
  });

  it("rejects an invalid password without creating a session", async () => {
    const before = await prisma.authSession.count({ where: { userId } });
    const response = await request(app).post("/api/v1/auth/login").send({ email, password: "wrong-password" });
    expect(response.status).toBe(401);
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(await prisma.authSession.count({ where: { userId } })).toBe(before);
  });

  it("rotates an opaque refresh token after access expiry and stores only its hash", async () => {
    const first = await login();
    const expiredAccess = testAccessToken(secret, userId, first.sessionId, -1);
    expect((await me(expiredAccess)).status).toBe(401);
    const originalSession = await prisma.authSession.findUniqueOrThrow({ where: { id: first.sessionId } });

    const rotated = await refresh(first.refresh);
    expect(rotated.status).toBe(204);
    const next = credentials(rotated);
    expect(next.access).not.toBe(first.access);
    expect(next.refresh).not.toBe(first.refresh);
    expect(next.sessionId).toBe(first.sessionId);
    expect((await me(next.access, true)).status).toBe(200);
    expect((await prisma.authSession.findUniqueOrThrow({ where: { id: first.sessionId } })).expiresAt)
      .toEqual(originalSession.expiresAt);
    expect(await prisma.authRefreshToken.findMany({ where: { sessionId: first.sessionId } })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tokenHash: createHash("sha256").update(first.refresh).digest("hex"), consumedAt: expect.any(Date) }),
        expect.objectContaining({ tokenHash: createHash("sha256").update(next.refresh).digest("hex"), consumedAt: null })
      ])
    );
  });

  it("revokes the entire reused family and leaves unrelated logins active", async () => {
    const first = await login();
    const other = await login();
    const rotated = await refresh(first.refresh);
    expect(rotated.status).toBe(204);
    const next = credentials(rotated);

    expect((await refresh(first.refresh)).status).toBe(401);
    expect((await refresh(next.refresh)).status).toBe(401);
    expect((await me(first.access)).status).toBe(401);
    expect((await me(next.access)).status).toBe(401);
    expect((await me(other.access)).status).toBe(200);
    expect((await prisma.authSession.findUniqueOrThrow({ where: { id: first.sessionId } })).revokedAt)
      .toBeInstanceOf(Date);
  });

  it("revokes concurrent rotations instead of leaving a forked token family", async () => {
    const first = await login();
    const results = await Promise.all([refresh(first.refresh), refresh(first.refresh)]);
    expect(results.map(({ status }) => status).sort()).toEqual([204, 401]);
    const winner = credentials(results.find(({ status }) => status === 204)!);
    expect((await refresh(winner.refresh)).status).toBe(401);
    expect((await me(winner.access)).status).toBe(401);
    expect(await prisma.authRefreshToken.count({ where: { sessionId: first.sessionId } })).toBe(2);
  });

  it("logs out using the refresh cookie even if the access token has expired", async () => {
    const first = await login();
    const expiredAccess = testAccessToken(secret, userId, first.sessionId, -1);
    const response = await request(app).post("/api/v1/auth/logout")
      .set("Cookie", `worksphere_access=${expiredAccess}; worksphere_refresh=${first.refresh}`);
    expect(response.status).toBe(204);
    expect((await me(first.access)).status).toBe(401);
    expect((await refresh(first.refresh)).status).toBe(401);
    expect((await request(app).post("/api/v1/auth/logout")).status).toBe(204);
  });

  it("revokes a session when logging out with only a valid bearer access token", async () => {
    const first = await login();
    const response = await request(app).post("/api/v1/auth/logout")
      .set("Authorization", `Bearer ${first.access}`);
    expect(response.status).toBe(204);
    expect((await me(first.access)).status).toBe(401);
    expect((await refresh(first.refresh)).status).toBe(401);
  });

  it("rejects both credentials after absolute session expiry", async () => {
    const first = await login();
    await prisma.authSession.update({
      where: { id: first.sessionId },
      data: { expiresAt: new Date(Date.now() - 1000) }
    });
    expect((await me(first.access)).status).toBe(401);
    expect((await refresh(first.refresh)).status).toBe(401);
  });
});
