import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../app.js";

describe("GET /api/v1/openapi.json", () => {
  it("publishes the current API contract", async () => {
    const response = await request(app).get("/api/v1/openapi.json");

    expect(response.status).toBe(200);
    expect(response.body.openapi).toBe("3.1.0");
    expect(response.body.paths["/api/v1/auth/me"].get.security).toContainEqual({ cookieAuth: [] });
    expect(response.body.paths["/api/v1/organizations"].post.security).toContainEqual({ cookieAuth: [] });
    expect(response.body.paths["/api/v1/organizations/{organizationId}"].delete.responses["204"]).toBeDefined();
    expect(response.body.paths["/api/v1/organizations/{organizationId}/members/{userId}"].delete).toBeDefined();
    expect(response.body.paths["/api/v1/organizations/{organizationId}/projects/{projectId}/tasks"].post).toBeDefined();
    expect(response.body.paths["/api/v1/notifications"].get.security).toContainEqual({ cookieAuth: [] });
  });
});
