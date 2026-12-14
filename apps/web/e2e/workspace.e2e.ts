import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

async function register(page: Page, email: string) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Test Owner");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("only-for-local-browser-tests");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Create your organization" })).toBeVisible();
}

test("owner completes a task, retries analytics, and signs out on a narrow screen", async ({ page, browser }) => {
  const suffix = randomUUID();
  const organization = `Browser workspace ${suffix}`;
  await register(page, `owner-${suffix}@example.test`);
  await page.getByLabel("Organization name").fill(organization);
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.getByRole("heading", { level: 1, name: organization })).toBeVisible();

  await page.getByLabel("New project name").fill("Browser project");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Tasks · Browser project" })).toBeVisible();
  const observer = await page.context().newPage();
  await observer.goto(page.url());
  await expect(observer.getByRole("heading", { name: "Tasks · Browser project" })).toBeVisible();
  await page.getByLabel("New task title").fill("Browser task");
  await page.getByRole("button", { name: "Add task" }).click();
  await expect(observer.getByLabel("Update status for Browser task")).toHaveValue("TODO");
  await page.getByLabel("Update status for Browser task").selectOption("DONE");
  await expect(page.getByText("Task status updated.")).toBeVisible();
  await expect(observer.getByLabel("Update status for Browser task")).toHaveValue("DONE");
  await observer.close();

  const analytics = page.getByRole("region", { name: "Delivery analytics" });
  await expect(analytics.getByText("Timed completions: 1")).toBeVisible();
  await expect(analytics.getByRole("row", { name: /Unassigned/ })).toBeVisible();
  await page.route("**/analytics/summary", route => route.fulfill({ status: 502, json: {} }), { times: 1 });
  await analytics.getByRole("button", { name: "Refresh analytics" }).click();
  await expect(analytics.getByRole("alert")).toContainText("Unable to load");
  await analytics.getByRole("button", { name: "Retry analytics" }).click();
  await expect(analytics.getByText("Timed completions: 1")).toBeVisible();
  await analytics.getByRole("button", { name: "Refresh in background" }).click();
  await expect(analytics.getByText("Background analytics updated.")).toBeVisible({ timeout: 15_000 });

  const organizationId = await page.evaluate(async () => {
    const response = await fetch("/api/v1/organizations");
    const { organizations } = await response.json() as { organizations: { id: string }[] };
    return organizations[0].id;
  });
  const outsider = await browser.newPage();
  try {
    await register(outsider, `outsider-${suffix}@example.test`);
    const status = await outsider.evaluate(id =>
      fetch(`/api/v1/organizations/${id}/analytics/summary`).then(response => response.status), organizationId
    );
    expect(status).toBe(404);
  } finally {
    await outsider.close();
  }

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/dashboard/ORGANIZATION_OWNER");
  await expect(page).toHaveURL(/\/login/);
});
