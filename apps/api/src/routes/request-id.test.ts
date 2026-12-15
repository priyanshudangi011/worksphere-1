import express from "express";
import request from "supertest";
import { expect, it, vi } from "vitest";
import { app } from "../app.js";
import { errorHandler } from "../middleware/error-handler.js";

it("generates a fresh request ID without trusting a supplied value", async () => {
  const first = await request(app).get("/api/v1/health").set("X-Request-Id", "untrusted");
  const second = await request(app).get("/api/v1/health");
  expect(first.headers["x-request-id"]).toMatch(/^[a-f0-9-]{36}$/);
  expect(second.headers["x-request-id"]).not.toBe(first.headers["x-request-id"]);
});

it("correlates unexpected errors without logging or returning sensitive error details", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const testApp = express();
  testApp.get("/", (_request, response) => {
    response.setHeader("X-Request-Id", "test-request");
    throw new Error("synthetic-credential-marker");
  });
  testApp.use(errorHandler);

  try {
    const result = await request(testApp).get("/");
    expect(result.status).toBe(500);
    expect(result.body).toEqual({ error: { message: "Internal server error" } });
    expect(log.mock.calls).toEqual([[JSON.stringify({
      event: "api.unhandled_error",
      requestId: "test-request",
      method: "GET",
      statusCode: 500
    })]]);
  } finally {
    log.mockRestore();
  }
});
