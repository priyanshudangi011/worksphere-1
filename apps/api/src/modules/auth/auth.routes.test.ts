import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";
import { registerSchema } from "./auth.schemas.js";
import { testAccessToken } from "../../test/auth-fixtures.js";

const mocks = vi.hoisted(() => ({
  login: vi.fn()
}));

vi.mock("./auth.service.js", () => ({
  authService: {
    login: mocks.login
  }
}));

const secret = "worksphere-test-secret-at-least-thirty-two-characters";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("authentication routes", () => {
  it("rejects access to the current-user endpoint without a bearer token", async () => {
    const response = await request(app).get("/api/v1/auth/me");

    expect(response.status).toBe(401);
    expect(response.body.error.message).toBe("Authentication required.");
  });

  it("rejects malformed or expired access tokens", async () => {
    vi.stubEnv("JWT_SECRET", secret);
    const expiredToken = testAccessToken(secret, "expired-user", "expired-session", -1);

    const malformedResponse = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", "Bearer not-a-jwt");
    const expiredResponse = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${expiredToken}`);

    expect(malformedResponse.status).toBe(401);
    expect(expiredResponse.status).toBe(401);
  });

  it("validates registration input before accessing the database", async () => {
    const response = await request(app).post("/api/v1/auth/register").send({
      name: "Jordan",
      email: "not-an-email",
      password: "short"
    });

    expect(response.status).toBe(400);
    expect(response.body.error.message).toBe("Invalid request data.");
  });

  it("normalizes email addresses before they reach persistence", () => {
    const result = registerSchema.safeParse({
      name: "Jordan",
      email: " JORDAN@EXAMPLE.COM ",
      password: "a-secure-password"
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe("jordan@example.com");
    }
  });

  it("rejects passwords that bcrypt would truncate", () => {
    const result = registerSchema.safeParse({
      name: "Jordan",
      email: "jordan@example.com",
      password: "é".repeat(37)
    });

    expect(result.success).toBe(false);
  });

  it("returns a client error for malformed JSON", async () => {
    const response = await request(app)
      .post("/api/v1/auth/register")
      .set("Content-Type", "application/json")
      .send('{"email":');

    expect(response.status).toBe(400);
    expect(response.body.error.message).toBe("Malformed JSON request body.");
  });

  it("sets two scoped HttpOnly and Secure cookies without returning credentials", async () => {
    vi.stubEnv("WEB_ORIGIN", "https://app.example.test");
    mocks.login.mockResolvedValue({
      user: { id: "user-1", name: "Jordan", email: "jordan@example.com" },
      accessToken: "signed-access-token",
      refreshToken: "opaque-refresh-token",
      expiresAt: new Date(Date.now() + 60_000)
    });

    const response = await request(app)
      .post("/api/v1/auth/login")
      .set("Origin", "https://app.example.test")
      .send({ email: "jordan@example.com", password: "a-secure-password" });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      user: { id: "user-1", name: "Jordan", email: "jordan@example.com" }
    });
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers["set-cookie"]).toEqual([
      expect.stringMatching(/^worksphere_access=.*Max-Age=900; Path=\/api\/v1;.*HttpOnly; Secure; SameSite=Lax$/),
      expect.stringMatching(/^worksphere_refresh=.*Path=\/api\/v1\/auth;.*HttpOnly; Secure; SameSite=Lax$/)
    ]);
  });

  it("rejects legacy JWTs with no revocable session", async () => {
    vi.stubEnv("JWT_SECRET", secret);
    const cookieToken = jwt.sign({}, secret, {
      subject: "cookie-user", issuer: "worksphere", audience: "worksphere-api", expiresIn: "15m"
    });
    const response = await request(app)
      .get("/api/v1/auth/me")
      .set("Cookie", `worksphere_access=${cookieToken}`);
    expect(response.status).toBe(401);
  });

  it("clears both cookies when logging out without credentials", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("WEB_ORIGIN", "http://localhost:3000");
    const response = await request(app).post("/api/v1/auth/logout");
    expect(response.status).toBe(204);
    expect(response.headers["set-cookie"]).toEqual([
      expect.stringMatching(/^worksphere_access=; Path=\/api\/v1;.*HttpOnly; Secure; SameSite=Lax$/),
      expect.stringMatching(/^worksphere_refresh=; Path=\/api\/v1\/auth;.*HttpOnly; Secure; SameSite=Lax$/)
    ]);
  });

  it.each(["login", "register", "refresh", "logout"])("rejects cross-origin browser %s before using credentials", async (path) => {
    vi.stubEnv("WEB_ORIGIN", "https://app.example.test");
    const response = await request(app)
      .post(`/api/v1/auth/${path}`)
      .set("Origin", "https://other.example.test");
    expect(response.status).toBe(403);
    expect(response.headers["set-cookie"]).toBeUndefined();
  });
});
