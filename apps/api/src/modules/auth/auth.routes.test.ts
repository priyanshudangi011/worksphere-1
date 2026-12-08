import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";
import { registerSchema } from "./auth.schemas.js";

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
    const expiredToken = jwt.sign({}, secret, { expiresIn: -1 });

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

  it("sets an HttpOnly session cookie instead of returning the access token", async () => {
    vi.stubEnv("JWT_SECRET", secret);
    mocks.login.mockResolvedValue({
      user: { id: "user-1", name: "Jordan", email: "jordan@example.com" },
      accessToken: "signed-access-token"
    });

    const response = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "jordan@example.com", password: "a-secure-password" });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      user: { id: "user-1", name: "Jordan", email: "jordan@example.com" }
    });
    expect(response.body.accessToken).toBeUndefined();
    expect(response.headers["set-cookie"][0]).toContain("HttpOnly");
    expect(response.headers["set-cookie"][0]).toContain("SameSite=Lax");
  });

  it("accepts a valid session cookie for authenticated requests", async () => {
    vi.stubEnv("JWT_SECRET", secret);
    const cookieToken = jwt.sign({}, secret, { subject: "cookie-user", expiresIn: "15m" });
    const response = await request(app)
      .post("/api/v1/auth/logout")
      .set("Cookie", `worksphere_access=${cookieToken}`);

    expect(response.status).toBe(204);
    expect(response.headers["set-cookie"][0]).toContain("worksphere_access=");
  });
});
