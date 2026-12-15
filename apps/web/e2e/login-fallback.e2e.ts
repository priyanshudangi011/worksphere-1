import { expect, test } from "@playwright/test";

test.use({ javaScriptEnabled: false });

test("native sign-in submission keeps credentials out of the URL", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email address").fill("fallback@example.test");
  await page.getByLabel("Password").fill("synthetic-fallback-password");

  await page.route(/\/login(?:\?|$)/, (route) => route.fulfill({ status: 405, body: "Sign-in requires JavaScript." }));
  const [request] = await Promise.all([
    page.waitForRequest((request) => request.isNavigationRequest()),
    page.getByRole("button", { name: "Sign in", exact: true }).click()
  ]);

  expect(request.method()).toBe("POST");
  expect(new URL(request.url()).search).toBe("");
});
