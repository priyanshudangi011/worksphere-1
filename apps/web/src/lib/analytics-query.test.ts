import { QueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { analyticsQueryOptions } from "./analytics-query";
import { apiRequest } from "./api";
import type { DashboardSession } from "./auth";

vi.mock("./api", () => ({ apiRequest: vi.fn() }));

const owner: DashboardSession = {
  userId: "owner",
  organizationId: "tenant/a",
  name: "Local Owner",
  email: "owner@example.test",
  role: "ORGANIZATION_OWNER",
  organizations: []
};

afterEach(() => vi.resetAllMocks());

it("uses distinct cache entries for each tenant, role and user", () => {
  const options = analyticsQueryOptions(owner);
  const client = new QueryClient();
  client.setQueryData(options.queryKey, { summary: {
    project_count: 1,
    active_project_count: 1,
    task_count: 12,
    completed_task_count: 0,
    overdue_task_count: 0,
    task_completion_rate: 0,
    completed_with_cycle_time: 0,
    average_cycle_time_hours: null,
    workload_by_assignee: []
  } });

  for (const session of [
    { ...owner, organizationId: "tenant-b" },
    { ...owner, role: "TEAM_MEMBER" as const },
    { ...owner, userId: "another-user" }
  ]) {
    expect(client.getQueryData(analyticsQueryOptions(session).queryKey)).toBeUndefined();
  }
  expect(analyticsQueryOptions({ ...owner, organizationId: undefined }).enabled).toBe(false);
  expect(analyticsQueryOptions({ ...owner, role: "PLATFORM_ADMIN" }).enabled).toBe(false);
});

it("fetches the encoded tenant route with a cancelable, uncached request", async () => {
  const client = new QueryClient();
  const result = { summary: { task_count: 12 } };
  vi.mocked(apiRequest).mockResolvedValue(result);

  await expect(client.fetchQuery(analyticsQueryOptions(owner))).resolves.toEqual(result);
  expect(apiRequest).toHaveBeenCalledWith("/organizations/tenant%2Fa/analytics/summary", {
    cache: "no-store",
    signal: expect.any(AbortSignal)
  });
});
