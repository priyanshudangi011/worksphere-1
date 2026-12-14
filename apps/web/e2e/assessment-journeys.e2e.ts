import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from "@playwright/test";

const password = "only-for-local-browser-tests";

async function register(request: APIRequestContext, name: string) {
  const email = `${randomUUID()}@example.test`;
  const response = await request.post("/api/v1/auth/register", { data: { name, email, password } });
  expect(response.status()).toBe(201);
  const { user } = await response.json() as { user: { id: string } };
  return { email, id: user.id };
}

async function organization(request: APIRequestContext, name: string) {
  const response = await request.post("/api/v1/organizations", { data: { name } });
  expect(response.status()).toBe(201);
  return (await response.json() as { organization: { id: string } }).organization.id;
}

async function project(request: APIRequestContext, organizationId: string, name: string) {
  const response = await request.post(`/api/v1/organizations/${organizationId}/projects`, { data: { name } });
  expect(response.status()).toBe(201);
  return (await response.json() as { project: { id: string } }).project.id;
}

async function invitation(request: APIRequestContext, organizationId: string, email: string, role: string) {
  const response = await request.post(`/api/v1/organizations/${organizationId}/invitations`, { data: { email, role } });
  expect(response.status()).toBe(201);
  return await response.json() as { invitationToken: string; invitation: { id: string } };
}

function invitationPath(token: string) {
  return `/accept-invitation?token=${encodeURIComponent(token)}`;
}

async function login(page: Page, email: string) {
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

async function openWorkspace(page: Page, role: string, organizationId?: string) {
  await page.goto(`/dashboard/${role}${organizationId ? `?organizationId=${organizationId}` : ""}`);
}

async function invitedAccount(browser: Browser, baseURL: string, owner: APIRequestContext, organizationId: string,
  name: string, role: "TEAM_MEMBER" | "PROJECT_MANAGER" | "AUDITOR") {
  const member = await browser.newPage({ baseURL });
  const user = await register(member.request, name);
  const { invitationToken } = await invitation(owner, organizationId, user.email, role);
  const accepted = await member.request.post("/api/v1/invitations/accept", { data: { token: invitationToken } });
  expect(accepted.status()).toBe(200);
  return { page: member, ...user };
}

test("accepts an invitation after signing in and rejects a wrong account and replay", async ({ page, browser, baseURL }) => {
  await register(page.request, "Owner");
  const org = await organization(page.request, "Invitation workspace");
  const invitee = await browser.newPage({ baseURL });
  const wrongAccount = await browser.newPage({ baseURL });
  try {
    const member = await register(invitee.request, "Invited member");
    await invitee.request.post("/api/v1/auth/logout");
    await register(wrongAccount.request, "Wrong account");

    await openWorkspace(page, "ORGANIZATION_OWNER", org);
    await page.getByLabel("Invite email address").fill(member.email);
    await page.getByLabel("Invitation role").selectOption("TEAM_MEMBER");
    const [created] = await Promise.all([
      page.waitForResponse(response => response.url().endsWith("/invitations") && response.request().method() === "POST"),
      page.getByRole("button", { name: "Send invitation" }).click()
    ]);
    expect(created.status()).toBe(201);
    const { invitationToken } = await created.json() as { invitationToken: string };
    const path = invitationPath(invitationToken);

    await wrongAccount.goto(path);
    await wrongAccount.getByRole("button", { name: "Accept invitation" }).click();
    await expect(wrongAccount.getByRole("main").getByRole("alert")).toHaveText("Invitation is invalid or unavailable.");
    const denied = await wrongAccount.request.get(`/api/v1/organizations/${org}`);
    expect(denied.status()).toBe(404);

    await invitee.goto(path);
    await invitee.getByRole("button", { name: "Accept invitation" }).click();
    await expect(invitee.getByRole("link", { name: "Sign in to accept" })).toBeFocused();
    await invitee.keyboard.press("Enter");
    await login(invitee, member.email);
    await expect(invitee).toHaveURL(/\/accept-invitation\?token=/);
    await expect(invitee.getByRole("link", { name: "Sign in to accept" })).toHaveCount(0);
    await invitee.getByRole("button", { name: "Accept invitation" }).click();
    await expect(invitee).toHaveURL(new RegExp(`/dashboard/TEAM_MEMBER\\?organizationId=${org}`));
    await expect(invitee.getByRole("heading", { name: "Invitation workspace" })).toBeVisible();
    await invitee.goto(path);
    await invitee.getByRole("button", { name: "Accept invitation" }).click();
    await expect(invitee.getByRole("main").getByRole("alert")).toHaveText("Invitation is invalid or unavailable.");
  } finally {
    await invitee.close();
    await wrongAccount.close();
  }
});

test("rejects a revoked invitation for the intended account", async ({ page, browser, baseURL }) => {
  await register(page.request, "Owner");
  const org = await organization(page.request, "Revocation workspace");
  const invitee = await browser.newPage({ baseURL });
  try {
    const member = await register(invitee.request, "Revoked invitee");
    const { invitationToken } = await invitation(page.request, org, member.email, "TEAM_MEMBER");
    await openWorkspace(page, "ORGANIZATION_OWNER", org);
    const row = page.locator("#invitations li").filter({ hasText: member.email });
    await row.getByRole("button", { name: "Revoke" }).click();
    await expect(row).toContainText("REVOKED");
    await invitee.goto(invitationPath(invitationToken));
    await invitee.getByRole("button", { name: "Accept invitation" }).click();
    await expect(invitee.getByRole("main").getByRole("alert")).toHaveText("Invitation is invalid or unavailable.");
  } finally {
    await invitee.close();
  }
});

test("a project manager assigns and reassigns work and member visibility follows", async ({ page, browser, baseURL }) => {
  await register(page.request, "Owner");
  const org = await organization(page.request, "Assignment workspace");
  const projectId = await project(page.request, org, "Assignment project");
  const manager = await invitedAccount(browser, baseURL!, page.request, org, "Manager", "PROJECT_MANAGER");
  const first = await invitedAccount(browser, baseURL!, page.request, org, "First member", "TEAM_MEMBER");
  const second = await invitedAccount(browser, baseURL!, page.request, org, "Second member", "TEAM_MEMBER");
  const tasksPath = `/api/v1/organizations/${org}/projects/${projectId}/tasks`;
  try {
    for (const member of [first, second]) {
      const response = await page.request.put(`/api/v1/organizations/${org}/projects/${projectId}/members`,
        { data: { userId: member.id, role: "MEMBER" } });
      expect(response.ok()).toBe(true);
      await openWorkspace(member.page, "TEAM_MEMBER", org);
      await expect(member.page.getByRole("heading", { name: "Tasks · Assignment project" })).toBeVisible();
    }
    await openWorkspace(manager.page, "PROJECT_MANAGER", org);
    await manager.page.getByLabel("New task title").fill("Reassignment browser task");
    await manager.page.getByLabel("Task assignee", { exact: true }).selectOption(first.id);
    const [created] = await Promise.all([
      manager.page.waitForResponse(response => response.url().endsWith(tasksPath) && response.request().method() === "POST"),
      manager.page.getByRole("button", { name: "Add task" }).click()
    ]);
    expect(created.status()).toBe(201);
    const { task } = await created.json() as { task: { id: string } };
    const title = "Reassignment browser task";
    const row = manager.page.locator("#tasks li").filter({ hasText: title });
    await expect(row).toContainText("First member");
    await expect(first.page.locator("#tasks").getByText(title, { exact: true })).toBeVisible();
    await expect(second.page.getByText(title, { exact: true })).toHaveCount(0);
    await row.getByText("Edit task", { exact: true }).click();
    await row.getByRole("combobox", { name: "Assignee", exact: true }).selectOption(second.id, { timeout: 8_000 });
    await row.getByRole("button", { name: "Save task" }).click();
    await expect(row).toContainText("Second member");
    await expect(first.page.getByText(title, { exact: true })).toHaveCount(0);
    await expect(second.page.locator("#tasks").getByText(title, { exact: true })).toBeVisible();
    expect((await first.page.request.get(`${tasksPath}/${task.id}`)).status()).toBe(404);
    await expect(second.page.getByRole("button", { name: "Add task" })).toHaveCount(0);
  } finally {
    await Promise.all([manager.page.close(), first.page.close(), second.page.close()]);
  }
});

test("switches organizations without showing the previous tenant during authorization", async ({ page, browser, baseURL }) => {
  await register(page.request, "Multi-organization owner");
  const first = await organization(page.request, "First workspace");
  const second = await organization(page.request, "Second workspace");
  await project(page.request, first, "First confidential project");
  await project(page.request, second, "Second confidential project");
  const outsider = await browser.newPage({ baseURL });
  try {
    await register(outsider.request, "Unrelated owner");
    const third = await organization(outsider.request, "Unrelated workspace");
    await openWorkspace(page, "ORGANIZATION_OWNER", first);
    const projectSection = page.locator("#projects");
    await expect(projectSection.getByText("First confidential project", { exact: true })).toBeVisible();
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/v1/auth/me", async route => {
      await pending;
      await route.continue();
    }, { times: 1 });
    try {
      await page.getByLabel("Switch organization").selectOption(second);
      await expect(page).toHaveURL(new RegExp(`organizationId=${second}`));
      await expect(page.getByText("First confidential project", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Checking workspace access…")).toBeVisible();
    } finally {
      release();
    }
    await expect(projectSection.getByText("Second confidential project", { exact: true })).toBeVisible();
    await expect(page.getByText("First confidential project", { exact: true })).toHaveCount(0);
    expect((await page.request.get(`/api/v1/organizations/${third}/projects`)).status()).toBe(404);
    await openWorkspace(page, "ORGANIZATION_OWNER", third);
    await expect(page).not.toHaveURL(new RegExp(`organizationId=${third}`));
    await expect(page.getByText("Unrelated workspace", { exact: true })).toHaveCount(0);
  } finally {
    await outsider.close();
  }
});

test("auditor can navigate by keyboard but cannot use owner controls or create projects", async ({ page, browser, baseURL }) => {
  await register(page.request, "Owner");
  const org = await organization(page.request, "Audit workspace");
  const auditor = await invitedAccount(browser, baseURL!, page.request, org, "Auditor", "AUDITOR");
  try {
    await openWorkspace(auditor.page, "ORGANIZATION_OWNER", org);
    await expect(auditor.page).toHaveURL(/\/dashboard\/AUDITOR/);
    const open = auditor.page.getByRole("button", { name: "Open navigation menu" });
    await open.focus();
    await auditor.page.keyboard.press("Enter");
    const close = auditor.page.getByRole("dialog", { name: "Workspace navigation menu" })
      .getByRole("button", { name: "Close navigation menu" });
    await expect(close).toBeFocused();
    await auditor.page.keyboard.press("Shift+Tab");
    await expect(auditor.page.getByRole("link", { name: "Reports", exact: true })).toBeFocused();
    await auditor.page.keyboard.press("Escape");
    await expect(open).toBeFocused();
    await expect(auditor.page.getByRole("navigation", { name: "Auditor navigation" })).toBeHidden();
    await auditor.page.keyboard.press("Enter");
    await auditor.page.keyboard.press("Tab");
    await expect(auditor.page.getByRole("link", { name: "WorkSphere" })).toBeFocused();
    await auditor.page.keyboard.press("Tab");
    await auditor.page.keyboard.press("Tab");
    await auditor.page.keyboard.press("Tab");
    await expect(auditor.page.getByRole("link", { name: "Audit logs", exact: true })).toBeFocused();
    await auditor.page.keyboard.press("Enter");
    await expect(auditor.page.locator("#audit-logs")).toBeFocused();
    await expect(auditor.page.getByRole("button", { name: "Send invitation" })).toHaveCount(0);
    expect((await auditor.page.request.post(`/api/v1/organizations/${org}/projects`, { data: { name: "Denied project" } })).status()).toBe(403);
  } finally {
    await auditor.page.close();
  }
});

test("platform admin reaches the platform dashboard and its queue navigation", async ({ page }) => {
  await page.goto("/login");
  await login(page, "playwright-platform-admin@example.test");
  await expect(page.getByRole("heading", { name: "Platform overview" })).toBeVisible();
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page.getByRole("navigation", { name: "Platform admin navigation" })
    .getByRole("link", { name: "Queue & outbox" }).click();
  await expect(page.locator("#jobs")).toBeFocused();
  await expect(page.getByRole("button", { name: "Send invitation" })).toHaveCount(0);
});

test("owner overview shows real projects and keeps administrative forms in their sections", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await register(page.request, "Overview owner");
  const org = await organization(page.request, "Owner overview workspace");
  const projectId = await project(page.request, org, "Overview project");
  const task = await page.request.post(`/api/v1/organizations/${org}/projects/${projectId}/tasks`, {
    data: { title: "Review the delivery brief" }
  });
  expect(task.status()).toBe(201);
  await openWorkspace(page, "ORGANIZATION_OWNER", org);

  const nav = page.getByRole("navigation", { name: "Organization owner navigation" });
  await expect(nav.getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("region", { name: "Project progress" }).getByText("Planning")).toBeVisible();
  await expect(page.getByRole("region", { name: "Projects overview" }).getByText("0% of tasks complete")).toBeVisible();
  await expect(page.getByRole("region", { name: "Task trends" }).getByText("Created", { exact: true }).first()).toBeVisible();
  await page.getByLabel("Trend date range").selectOption("7");
  const quickActions = page.getByRole("navigation", { name: "Owner quick actions" });
  await expect(quickActions.getByRole("link", { name: "Create task" })).toHaveAttribute("href", "#tasks");
  await expect(page.getByRole("region", { name: "Recent activity" }).getByText("Project created")).toBeVisible();
  await expect(page.getByRole("region", { name: "Recent task updates" }).getByText("Review the delivery brief")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tasks · Overview project" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Organization settings" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Workflow rules" })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("owner-desktop.png"), fullPage: false });
  const sectionSearch = page.getByLabel("Search workspace sections");
  await sectionSearch.focus();
  await page.keyboard.press("Enter");
  const sectionQuery = page.getByLabel("Find a section");
  await expect(sectionQuery).toBeFocused();
  await sectionQuery.fill("milestones");
  await sectionQuery.press("Enter");
  await expect(page.locator("#milestones")).toBeFocused();

  const account = page.getByLabel("Account options for Overview owner");
  await account.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("banner").getByRole("link", { name: "Organization settings" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(account).toBeFocused();

  await nav.getByRole("link", { name: "Organization settings" }).click();
  await expect(page.getByRole("heading", { name: "Organization settings" })).toBeVisible();
  await expect(page.locator("#organization-settings")).toBeFocused();
  await expect(page.getByRole("heading", { name: "Tasks · Overview project" })).toBeHidden();
  await nav.getByRole("link", { name: "Workflows" }).click();
  await expect(nav.getByRole("link", { name: "Workflows" })).toHaveAttribute("aria-current", "location");
  await expect(page.getByRole("heading", { name: "Workflow rules" })).toBeVisible();
  await page.goBack();
  await expect(nav.getByRole("link", { name: "Organization settings" })).toHaveAttribute("aria-current", "location");
  await nav.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Tasks · Overview project" })).toBeVisible();

  await page.setViewportSize({ width: 820, height: 950 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath("owner-tablet.png"), fullPage: false });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath("owner-mobile.png"), fullPage: false });
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await expect(page.getByRole("dialog", { name: "Workspace navigation menu" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Open navigation menu" })).toBeFocused();
});

async function verifyResponsiveDashboard(page: Page, region: string) {
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole("region", { name: region, exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width < 1024) {
      const menu = page.getByRole("button", { name: "Open navigation menu" });
      await menu.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog").getByRole("button", { name: "Close navigation menu" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(menu).toBeFocused();
    }
  }
}

async function verifyLoadingAndError(page: Page, pattern: (url: URL) => boolean,
  reload: () => Promise<void>, loadingText: string, errorText: string, scope: Locator | Page = page) {
  const release = Promise.withResolvers<void>();
  await page.route(pattern, async route => {
    await release.promise;
    await route.fulfill({ status: 503, json: { error: "Temporarily unavailable" } });
  });
  try {
    await reload();
    await expect(scope.getByText(loadingText, { exact: true })).toBeVisible();
  } finally {
    release.resolve();
  }
  await expect(scope.getByText(errorText)).toBeVisible();
  await page.unroute(pattern);
}

test("manager overview reflects real project workload and preserves management deep links", async ({ page, browser, baseURL }, testInfo) => {
  await register(page.request, "Manager fixture owner");
  const org = await organization(page.request, "Manager dashboard workspace");
  const projectId = await project(page.request, org, "Delivery portfolio");
  const manager = await invitedAccount(browser, baseURL!, page.request, org, "Dashboard manager", "PROJECT_MANAGER");
  const open = () => openWorkspace(manager.page, "PROJECT_MANAGER", org);
  try {
    await open();
    await expect(manager.page.getByText("No open tasks across your visible projects.")).toBeVisible();
    const task = await page.request.post(`/api/v1/organizations/${org}/projects/${projectId}/tasks`,
      { data: { title: "Triage delivery", priority: "HIGH" } });
    expect(task.status()).toBe(201);
    await expect(manager.page.getByRole("region", { name: "Team workload" }).getByText("Unassigned")).toBeVisible();
    await expect(manager.page.getByRole("region", { name: "Project portfolio" }).getByText("Delivery portfolio")).toBeVisible();
    const progress = manager.page.getByRole("progressbar", { name: "Tasks completed" });
    await expect(progress).toHaveAttribute("max", "1");
    await expect(progress).toHaveAttribute("value", "0");
    await verifyResponsiveDashboard(manager.page, "Project manager summary");
    await manager.page.setViewportSize({ width: 820, height: 900 });
    await manager.page.screenshot({ path: testInfo.outputPath("manager-tablet.png"), animations: "disabled" });
    await manager.page.getByRole("link", { name: "Manage tasks" }).click();
    await expect(manager.page.locator("#tasks")).toBeFocused();
    await expect(manager.page.getByLabel("New task title")).toBeVisible();
    await verifyLoadingAndError(manager.page, url => url.pathname.endsWith("/tasks") && url.searchParams.get("pageSize") === "100",
      open, "Loading team workload…", "Unable to load team workload.");
  } finally {
    await manager.page.close();
  }
});

test("member overview shows assigned priorities and due dates with project access intact", async ({ page, browser, baseURL }, testInfo) => {
  await register(page.request, "Member fixture owner");
  const org = await organization(page.request, "Member dashboard workspace");
  const projectId = await project(page.request, org, "Member portfolio");
  const member = await invitedAccount(browser, baseURL!, page.request, org, "Dashboard member", "TEAM_MEMBER");
  const open = () => openWorkspace(member.page, "TEAM_MEMBER", org);
  try {
    const response = await page.request.put(`/api/v1/organizations/${org}/projects/${projectId}/members`,
      { data: { userId: member.id, role: "MEMBER" } });
    expect(response.ok()).toBe(true);
    await open();
    await expect(member.page.getByText("You have no open tasks with due dates.")).toBeVisible();
    const tasksPath = `/api/v1/organizations/${org}/projects/${projectId}/tasks`;
    expect((await page.request.post(tasksPath, { data: {
      title: "Review next delivery", priority: "URGENT", assigneeId: member.id, dueAt: "2027-02-13T12:00:00.000Z"
    } })).status()).toBe(201);
    expect((await page.request.post(tasksPath, { data: { title: "Private unassigned work" } })).status()).toBe(201);
    const deadlines = member.page.getByRole("region", { name: "Next due tasks" });
    await expect(deadlines.getByText("Review next delivery")).toBeVisible();
    await expect(deadlines.getByText(/Urgent priority/)).toBeVisible();
    await expect(deadlines.locator("time")).toHaveAttribute("datetime", /2027-02-13/);
    await expect(member.page.getByText("Private unassigned work")).toHaveCount(0);
    await expect(member.page.getByRole("progressbar", { name: "Tasks completed" })).toHaveAttribute("max", "1");
    await verifyResponsiveDashboard(member.page, "My work summary");
    await member.page.setViewportSize({ width: 390, height: 900 });
    await member.page.screenshot({ path: testInfo.outputPath("member-mobile.png"), animations: "disabled" });
    await member.page.getByRole("link", { name: "View calendar" }).click();
    await expect(member.page.locator("#calendar")).toBeFocused();
    await expect(member.page.getByLabel("Update status for Review next delivery")).toBeVisible();
    await verifyLoadingAndError(member.page, url => url.pathname.endsWith("/tasks") && url.searchParams.get("pageSize") === "100",
      open, "Loading due tasks…", "Unable to load due tasks.");
  } finally {
    await member.page.close();
  }
});

test("auditor overview reads audit events and reports without exposing mutation controls", async ({ page, browser, baseURL }, testInfo) => {
  await register(page.request, "Auditor fixture owner");
  const org = await organization(page.request, "Read-only dashboard workspace");
  const projectId = await project(page.request, org, "Audited project");
  expect((await page.request.post(`/api/v1/organizations/${org}/projects/${projectId}/tasks`,
    { data: { title: "Audited task" } })).status()).toBe(201);
  const auditor = await invitedAccount(browser, baseURL!, page.request, org, "Dashboard auditor", "AUDITOR");
  const open = () => openWorkspace(auditor.page, "AUDITOR", org);
  try {
    await open();
    await expect(auditor.page.getByRole("region", { name: "Recent audit events" }).getByText("Task created")).toBeVisible();
    await verifyResponsiveDashboard(auditor.page, "Auditor summary");
    await auditor.page.setViewportSize({ width: 1440, height: 900 });
    await auditor.page.screenshot({ path: testInfo.outputPath("auditor-desktop.png"), animations: "disabled" });
    await auditor.page.getByRole("link", { name: "Filter audit logs" }).click();
    await expect(auditor.page.locator("#audit-logs")).toBeFocused();
    await auditor.page.getByLabel("Action", { exact: true }).fill("nonexistent.event");
    await auditor.page.locator("#activity").getByRole("button", { name: "Apply filters" }).click();
    await expect(auditor.page.locator("#activity")).toContainText("No audit events");
    await expect(auditor.page.getByRole("button", { name: "Refresh analytics", exact: true })).toBeVisible();
    await expect(auditor.page.getByRole("button", { name: "Refresh in background" })).toHaveCount(0);
    await expect(auditor.page.getByLabel("Update status for Audited task")).toHaveCount(0);
    await expect(auditor.page.getByLabel("Upload file")).toHaveCount(0);
    await auditor.page.locator("#tasks").getByText("Comments", { exact: true }).click();
    await expect(auditor.page.getByRole("button", { name: "Post", exact: true })).toHaveCount(0);
    await verifyLoadingAndError(auditor.page, url => url.pathname.endsWith("/audit-logs") && url.searchParams.get("pageSize") === "4",
      open, "Loading audit activity…", "Unable to load audit activity.", auditor.page.getByRole("region", { name: "Recent audit events" }));
  } finally {
    await auditor.page.close();
  }
});

test("platform overview stays platform-scoped and distinguishes empty and failed operations", async ({ page }, testInfo) => {
  await page.goto("/login");
  await login(page, "playwright-platform-admin@example.test");
  const reports = page.getByRole("region", { name: "Platform reports" });
  await expect(reports.getByText("Organizations", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Recent outbox failures" }).getByText("No failed outbox events.")).toBeVisible();
  await verifyResponsiveDashboard(page, "Platform reports");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: testInfo.outputPath("platform-desktop.png"), animations: "disabled" });
  await expect(page.getByLabel("Switch organization")).toHaveCount(0);
  await page.getByRole("link", { name: "Open queue and outbox" }).click();
  await expect(page.locator("#jobs")).toBeFocused();
  await verifyLoadingAndError(page, url => url.pathname === "/api/v1/admin/summary", () => openWorkspace(page, "PLATFORM_ADMIN"),
    "Loading outbox activity…", "Unable to load outbox activity.");
  await page.getByRole("button", { name: "Retry platform data" }).click();
  await expect(page.getByRole("region", { name: "Recent outbox failures" }).getByText("No failed outbox events.")).toBeVisible();
});

test("owner still distinguishes empty and unavailable overview panels at responsive widths", async ({ page }) => {
  await register(page.request, "Empty owner fixture");
  const org = await organization(page.request, "Empty owner dashboard");
  const open = () => openWorkspace(page, "ORGANIZATION_OWNER", org);
  await open();
  await expect(page.getByText("No projects to report yet.")).toBeVisible();
  await verifyResponsiveDashboard(page, "Organization summary");
  await verifyLoadingAndError(page, url => url.pathname.endsWith("/audit-logs") && url.searchParams.get("pageSize") === "4",
    open, "Loading activity…", "Activity is unavailable.");
});

test("authorizes project membership, nested task navigation, and versioned subtask editing", async ({ page, browser, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await register(page.request, "Hierarchy owner");
  const org = await organization(page.request, "Hierarchy workspace");
  const projectId = await project(page.request, org, "Design delivery");
  const path = `/api/v1/organizations/${org}/projects/${projectId}`;
  const member = await invitedAccount(browser, baseURL!, page.request, org, "Delivery member", "TEAM_MEMBER");
  const manager = await invitedAccount(browser, baseURL!, page.request, org, "Delivery manager", "PROJECT_MANAGER");
  const auditor = await invitedAccount(browser, baseURL!, page.request, org, "Delivery auditor", "AUDITOR");
  try {
    await openWorkspace(page, "ORGANIZATION_OWNER", org);
    const roster = page.getByRole("region", { name: "Project members" });
    await roster.getByLabel("Organization member").selectOption(member.id);
    await roster.getByRole("button", { name: "Add project member" }).click();
    await expect(roster.getByText("Delivery member", { exact: true })).toBeVisible();
    await roster.screenshot({ path: testInfo.outputPath("project-members.png") });

    const created = await page.request.post(`${path}/tasks`, { data: { title: "Release design", assigneeId: member.id } });
    expect(created.status()).toBe(201);
    const parent = (await created.json()).task as { id: string };
    await openWorkspace(manager.page, "PROJECT_MANAGER", org);
    const managerRoster = manager.page.getByRole("region", { name: "Project members" });
    await expect(managerRoster.getByText("Delivery member", { exact: true })).toBeVisible();
    await expect(managerRoster.getByRole("button", { name: /Add project member|Remove/ })).toHaveCount(0);
    expect((await manager.page.request.delete(`${path}/members/${member.id}`)).status()).toBe(403);

    await manager.page.getByRole("button", { name: "Open details for Release design" }).click();
    const details = manager.page.getByRole("dialog", { name: "Release design" });
    await expect(details.getByText("No visible subtasks.")).toBeVisible();
    const newSubtask = details.getByRole("form", { name: "Create subtask" });
    await newSubtask.getByLabel("Subtask title").fill("Prepare release notes");
    const [childResponse] = await Promise.all([
      manager.page.waitForResponse(response => response.url().endsWith(`${path}/tasks`) && response.request().method() === "POST"),
      newSubtask.getByRole("button", { name: "Add subtask" }).click()
    ]);
    expect(childResponse.status()).toBe(201);
    const child = (await childResponse.json()).task as { id: string; version: number };
    await details.getByRole("button", { name: "Prepare release notes" }).click();
    const childDetails = manager.page.getByRole("dialog", { name: "Prepare release notes" });
    await expect(childDetails.getByRole("button", { name: "Open parent task" })).toBeVisible();

    await openWorkspace(member.page, "TEAM_MEMBER", org);
    await member.page.getByRole("button", { name: "Open details for Release design" }).click();
    const memberDetails = member.page.getByRole("dialog", { name: "Release design" });
    await expect(memberDetails.getByText("No visible subtasks.")).toBeVisible();
    await expect(memberDetails.getByRole("form", { name: "Create subtask" })).toHaveCount(0);
    expect((await member.page.request.get(`${path}/tasks/${child.id}`)).status()).toBe(404);
    expect((await member.page.request.post(`${path}/tasks`, {
      data: { title: "Denied subtask", parentId: parent.id }
    })).status()).toBe(403);
    expect((await member.page.request.get(`${path}/members`)).status()).toBe(403);

    await childDetails.getByText("Edit task", { exact: true }).click();
    const childAssignee = childDetails.getByRole("combobox", { name: "Assignee", exact: true });
    await childAssignee.selectOption(member.id, { timeout: 8000 });
    const competing = await page.request.patch(`${path}/tasks/${child.id}`, { data: { version: child.version, priority: "HIGH" } });
    expect(competing.status()).toBe(200);
    await childDetails.getByRole("button", { name: "Save task" }).click();
    await childDetails.getByRole("button", { name: "Reload latest task and review draft" }).click();
    await expect(childAssignee).toHaveValue(member.id);
    await childDetails.getByRole("button", { name: "Save task" }).click();
    await expect(childDetails.getByText(/HIGH.*Delivery member/)).toBeVisible();
    await childDetails.getByLabel("Subtask title").fill("Proofread notes");
    await childDetails.getByRole("button", { name: "Add subtask" }).click();
    await childDetails.getByRole("button", { name: "Proofread notes" }).click();
    const grandchild = manager.page.getByRole("dialog", { name: "Proofread notes" });
    await expect(grandchild.getByRole("button", { name: "Open parent task" })).toBeVisible();
    await grandchild.getByRole("button", { name: "Back to previous task" }).click();
    await childDetails.getByRole("button", { name: "Open parent task" }).click();
    await expect(details.getByRole("button", { name: "Prepare release notes" })).toBeVisible();
    await details.screenshot({ path: testInfo.outputPath("subtask-details.png") });

    await expect(memberDetails.getByRole("button", { name: "Prepare release notes" })).toBeVisible();
    await memberDetails.getByRole("button", { name: "Prepare release notes" }).click();
    const memberChild = member.page.getByRole("dialog", { name: "Prepare release notes" });
    await expect(memberChild.getByLabel("Task status")).toBeVisible();
    await expect(memberChild.getByText("No visible subtasks.")).toBeVisible();
    await member.page.setViewportSize({ width: 390, height: 844 });
    await memberChild.screenshot({ path: testInfo.outputPath("subtask-mobile.png") });

    await openWorkspace(auditor.page, "AUDITOR", org);
    await auditor.page.getByRole("button", { name: "Open details for Release design" }).click();
    const auditDetails = auditor.page.getByRole("dialog", { name: "Release design" });
    await expect(auditDetails.getByRole("button", { name: "Prepare release notes" })).toBeVisible();
    await expect(auditDetails.getByRole("form", { name: "Create subtask" })).toHaveCount(0);
    await expect(auditDetails.getByText("Edit task", { exact: true })).toHaveCount(0);
    expect((await auditor.page.request.patch(`${path}/tasks/${parent.id}/status`, { data: { status: "DONE", version: 1 } })).status()).toBe(403);

    page.once("dialog", dialog => dialog.accept());
    await roster.getByRole("button", { name: "Remove Delivery member from project" }).click();
    await expect(roster.getByText("Delivery member", { exact: true })).toHaveCount(0);
    expect((await member.page.request.get(`${path}/tasks/${child.id}`)).status()).toBe(404);
  } finally {
    await Promise.all([member.page.close(), manager.page.close(), auditor.page.close()]);
  }
});

test("filters and pages authorized projects and tasks and searches beyond the loaded parent candidates", async ({ page }) => {
  await register(page.request, "Portfolio owner");
  const org = await organization(page.request, "Paginated portfolio");
  const projectId = await project(page.request, org, "Portfolio 00");
  for (let start = 1; start <= 21; start += 5) {
    await Promise.all(Array.from({ length: Math.min(5, 22 - start) }, (_, index) =>
      project(page.request, org, `Portfolio ${String(start + index).padStart(2, "0")}`)));
  }
  const taskPath = `/api/v1/organizations/${org}/projects/${projectId}/tasks`;
  const createTask = async (title: string, priority = "MEDIUM") => {
    const response = await page.request.post(taskPath, { data: { title, priority } });
    expect(response.status()).toBe(201);
    return (await response.json()).task as { id: string };
  };
  const desiredParent = await createTask("Zebra parent", "URGENT");
  const child = await createTask("Aardvark child");
  for (let start = 1; start <= 21; start += 5) {
    await Promise.all(Array.from({ length: Math.min(5, 22 - start) }, (_, index) =>
      createTask(`Entry ${String(start + index).padStart(2, "0")}`)));
  }
  await openWorkspace(page, "ORGANIZATION_OWNER", org);
  const projectFilters = page.getByRole("search", { name: "Filter projects" });
  await projectFilters.getByLabel("Search projects").fill("Portfolio");
  await projectFilters.getByRole("combobox", { name: "Sort by" }).selectOption("name");
  await projectFilters.getByRole("button", { name: "Apply filters" }).click();
  const projectPages = page.getByRole("navigation", { name: "Projects pagination" });
  const projectSection = page.locator("#projects");
  await expect(projectSection.getByRole("button", { name: /Portfolio 00/ })).toBeVisible();
  await projectPages.getByRole("button", { name: "Next" }).click();
  await expect(projectSection.getByRole("button", { name: /Portfolio 21/ })).toBeVisible();
  await expect(projectSection.getByRole("button", { name: /Portfolio 00/ })).toHaveCount(0);
  await projectPages.getByRole("button", { name: "Previous" }).click();
  await projectSection.getByRole("button", { name: /Portfolio 00/ }).click();

  const taskFilters = page.getByRole("search", { name: "Filter tasks" });
  await taskFilters.getByRole("combobox", { name: "Sort by" }).selectOption("title");
  await taskFilters.getByRole("button", { name: "Apply filters" }).click();
  const taskPages = page.getByRole("navigation", { name: "Tasks pagination" });
  await taskPages.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("button", { name: "Open details for Zebra parent" })).toBeVisible();
  await taskFilters.getByLabel("Search tasks").fill("Aardvark");
  await taskFilters.getByRole("button", { name: "Apply filters" }).click();
  await expect(taskPages.getByText("Page 1")).toBeVisible();
  await expect(page.getByRole("button", { name: "Open details for Zebra parent" })).toHaveCount(0);
  await page.getByRole("button", { name: "Open details for Aardvark child" }).click();
  const details = page.getByRole("dialog", { name: "Aardvark child" });
  await details.getByText("Edit task", { exact: true }).click();
  await details.getByLabel("Search parent tasks").fill("Zebra");
  await details.getByRole("button", { name: "Find parents" }).click();
  await details.getByRole("combobox", { name: "Parent task", exact: true }).selectOption(desiredParent.id);
  await details.getByRole("button", { name: "Save task" }).click();
  await expect(details.getByRole("button", { name: "Open parent task" })).toBeVisible();
  expect((await (await page.request.get(`${taskPath}/${child.id}`)).json()).task.parentId).toBe(desiredParent.id);
});
