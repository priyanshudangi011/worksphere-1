import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { app } from "../app.js";
import { probeDatabase } from "../db/readiness.js";

vi.mock("../db/readiness.js", () => ({ probeDatabase: vi.fn() }));

describe("GET /api/v1/ready", () => {
  it("reports readiness when the database responds", async () => {
    vi.mocked(probeDatabase).mockResolvedValueOnce(undefined);

    const response = await request(app).get("/api/v1/ready");

    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body).toEqual({ status: "ready", service: "worksphere-api" });
    expect(probeDatabase).toHaveBeenCalled();
  });

  it.each([
    ["unavailable", "password authentication failed for private-role"],
    ["timed out", "Query read timeout"]
  ])("reports 503 without database details when the probe is %s", async (_reason, message) => {
    vi.mocked(probeDatabase).mockRejectedValueOnce(new Error(message));

    const response = await request(app).get("/api/v1/ready");

    expect(response.status).toBe(503);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body).toEqual({ status: "unavailable", service: "worksphere-api" });
  });
});
