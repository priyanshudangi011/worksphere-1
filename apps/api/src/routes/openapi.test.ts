import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../app.js";

describe("GET /api/v1/openapi.json", () => {
  it("publishes the current API contract", async () => {
    const response = await request(app).get("/api/v1/openapi.json");

    expect(response.status).toBe(200);
    expect(response.body.openapi).toBe("3.1.0");
    expect(response.body.paths["/api/v1/ready"].get.responses["503"]).toBeDefined();
    expect(response.body.paths["/api/v1/auth/me"].get.security).toContainEqual({ cookieAuth: [] });
    expect(response.body.paths["/api/v1/auth/refresh"].post.security).toEqual([{ refreshCookieAuth: [] }]);
    expect(response.body.paths["/api/v1/organizations"].post.security).toContainEqual({ cookieAuth: [] });
    expect(response.body.paths["/api/v1/organizations/{organizationId}"].delete.responses["204"]).toBeDefined();
    expect(response.body.paths["/api/v1/organizations/{organizationId}/members/{userId}"].delete).toBeDefined();
    expect(response.body.paths["/api/v1/organizations/{organizationId}/invitations/{invitationId}/resend"].post).toBeDefined();
    expect(response.body.paths["/api/v1/organizations/{organizationId}/projects/{projectId}/tasks"].post).toBeDefined();
    const taskPath = "/api/v1/organizations/{organizationId}/projects/{projectId}/tasks/{taskId}";
    for (const path of [taskPath, `${taskPath}/status`]) {
      const update = response.body.paths[path].patch;
      expect(update.requestBody.content["application/json"].schema.required).toContain("version");
      expect(update.responses["409"]).toBeDefined();
    }
    expect(response.body.paths["/api/v1/notifications"].get.security).toContainEqual({ cookieAuth: [] });
    const analytics = response.body.paths["/api/v1/organizations/{organizationId}/analytics/summary"].get;
    expect(analytics.security).toContainEqual({ cookieAuth: [] });
    const metrics = analytics.responses["200"].content["application/json"].schema.properties.summary;
    expect(metrics.required).toEqual(expect.arrayContaining(["workload_by_assignee", "average_cycle_time_hours"]));
  });
});
