// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { apiRequest } from "@/lib/api";
import { OwnerOverview } from "./OwnerOverview";
import { bucketTaskTrends } from "./OwnerTaskTrends";

vi.mock("@/lib/api", () => ({ apiRequest: vi.fn() }));

function renderOverview(overrides: Partial<ComponentProps<typeof OwnerOverview>> = {}) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <OwnerOverview organizationPath="/organizations/test-org" projects={[]} taskPreview={{ status: "ready", tasks: [] }}
        analytics={{ status: "loading" }} workspaceAvailable revision={0} {...overrides} />
    </QueryClientProvider>
  );
  return client;
}

beforeEach(() => {
  vi.mocked(apiRequest).mockReset();
});
afterEach(cleanup);

it("uses real source data for project, task and activity panels", async () => {
  vi.mocked(apiRequest).mockResolvedValue({
    events: [{ id: "one", action: "task.status_changed", actor: { name: "Casey" }, createdAt: "2026-04-08T00:00:00Z" }]
  });
  const project = { id: "one", name: "Project Orion", status: "ACTIVE" as const };
  const client = renderOverview({
    project, projects: [project],
    taskPreview: { status: "ready", tasks: [{ id: "t1", title: "Review brief", status: "DONE", updatedAt: "2026-04-08T00:00:00Z" }] }
  });
  try {
    expect(within(screen.getByRole("region", { name: "Project progress" })).getByText("Active")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Recent task updates" })).getByText("Review brief")).toBeTruthy();
    expect(await screen.findByText("Task status changed")).toBeTruthy();
    expect(apiRequest).toHaveBeenCalledWith("/organizations/test-org/audit-logs?page=1&pageSize=4",
      expect.objectContaining({ cache: "no-store" }));
  } finally {
    client.clear();
  }
});

it("shows empty states without generating activity or progress", async () => {
  vi.mocked(apiRequest).mockResolvedValue({ events: [] });
  const client = renderOverview();
  try {
    expect(screen.getByText("No projects to report yet.")).toBeTruthy();
    expect(await screen.findByText("No activity recorded yet.")).toBeTruthy();
  } finally {
    client.clear();
  }
});

it("keeps errors distinct from empty results", async () => {
  vi.mocked(apiRequest).mockRejectedValue(new Error("Unavailable"));
  const client = renderOverview({
    project: { id: "one", name: "Orion", status: "ACTIVE" },
    workspaceAvailable: false, taskPreview: { status: "error" }, analytics: { status: "error" }
  });
  try {
    expect(screen.getByText("Project progress is unavailable.")).toBeTruthy();
    expect(screen.getByText("Task updates are unavailable.")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Retry activity" })).toBeTruthy();
    expect(screen.queryByText("No activity recorded yet.")).toBeNull();
  } finally {
    client.clear();
  }
});

it("combines complete UTC day totals into chart periods without capping the counts", () => {
  const buckets = bucketTaskTrends({
    from: "2026-04-04T00:00:00Z", asOf: "2026-04-10T14:00:00Z",
    days: [{ day: "2026-04-09", created: 123, completed: 115 }]
  }, 7);
  expect(buckets[5]).toMatchObject({ created: 123, completed: 115 });
  expect(buckets.every((bucket, index) => index === 5 || (bucket.created === 0 && bucket.completed === 0))).toBe(true);
});
