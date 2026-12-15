import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AnalyticsSummary } from "../components/DeliveryAnalytics";
import { apiRequest } from "./api";
import type { DashboardSession } from "./auth";

export function analyticsQueryOptions(session: DashboardSession) {
  return queryOptions({
    queryKey: ["analytics-summary", session.userId, session.organizationId, session.role] as const,
    queryFn: ({ signal }) => apiRequest<{ summary: AnalyticsSummary }>(
      `/organizations/${encodeURIComponent(session.organizationId ?? "")}/analytics/summary`,
      { signal, cache: "no-store" }
    ),
    enabled: Boolean(session.organizationId) && session.role !== "PLATFORM_ADMIN",
    retry: false
  });
}

export function useAnalyticsSummary(session: DashboardSession) {
  const client = useQueryClient();
  const options = analyticsQueryOptions(session);
  const query = useQuery(options);

  return {
    query,
    invalidate: () => client.invalidateQueries({ queryKey: options.queryKey, exact: true }),
    setSummary: (summary: AnalyticsSummary) => client.setQueryData(options.queryKey, { summary })
  };
}
