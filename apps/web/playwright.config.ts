import { defineConfig } from "@playwright/test";

const baseURL = new URL(process.env.WORKSPHERE_E2E_WEB_URL ?? "http://localhost:3000");
if (baseURL.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(baseURL.hostname) ||
    baseURL.username || baseURL.password) {
  throw new Error("Browser tests require the disposable localhost WorkSphere stack.");
}

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.e2e.ts",
  timeout: 60_000,
  use: {
    baseURL: baseURL.origin,
    browserName: "chromium",
    channel: process.env.WORKSPHERE_TEST_USE_CHROME === "1" ? "chrome" : undefined,
    viewport: { width: 390, height: 844 },
    trace: "retain-on-failure"
  }
});
