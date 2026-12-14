"use client";

import { useQuery } from "@tanstack/react-query";
import { ChartNoAxesCombined } from "lucide-react";
import { useState, type ReactNode } from "react";
import { apiRequest } from "@/lib/api";
import { DashboardPanel, DashboardPanelState } from "./DashboardOverview";

type TrendDay = { day: string; created: number; completed: number };
type TrendReport = { from: string; asOf: string; days: TrendDay[] };

const day = 86_400_000;
const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

export function bucketTaskTrends(report: TrendReport | undefined, range: number) {
  if (!report) return [];
  const start = Date.parse(report.from);
  if (!Number.isFinite(start)) return [];
  const width = range <= 7 ? 1 : range / 6;
  const buckets = Array.from({ length: Math.ceil(range / width) }, (_, index) => ({
    label: shortDate.format(start + index * width * day),
    created: 0,
    completed: 0
  }));
  for (const entry of report.days) {
    const index = Math.floor((Date.parse(entry.day) - start) / (width * day));
    const bucket = buckets[index];
    if (!bucket) continue;
    bucket.created += entry.created;
    bucket.completed += entry.completed;
  }
  return buckets;
}

export function OwnerTaskTrends({ organizationPath, revision }: { organizationPath: string; revision: number }) {
  const [range, setRange] = useState(30);
  const trend = useQuery({
    queryKey: ["owner-task-trends", organizationPath, revision, range],
    queryFn: ({ signal }) => apiRequest<TrendReport>(
      `${organizationPath}/analytics/task-trends?days=${range}`, { signal, cache: "no-store" }
    ),
    enabled: Boolean(organizationPath),
    retry: false,
    gcTime: 60_000
  });
  const buckets = bucketTaskTrends(trend.data, range);
  const max = Math.max(1, ...buckets.flatMap(({ created, completed }) => [created, completed]));
  let chart: ReactNode = null;

  if (buckets.some(bucket => bucket.created || bucket.completed)) {
    chart = (
      <>
        <dl className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
          <div className="flex items-center gap-2"><dt className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-violet-600" />Created</dt>
            <dd className="font-semibold">{buckets.reduce((sum, item) => sum + item.created, 0)}</dd></div>
          <div className="flex items-center gap-2"><dt className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-teal-600" />Completion transitions</dt>
            <dd className="font-semibold">{buckets.reduce((sum, item) => sum + item.completed, 0)}</dd></div>
        </dl>
        <div className="mt-3" aria-hidden="true">
          <div className="grid h-36 items-end gap-2 border-b border-slate-200 bg-linear-to-t from-violet-50/80 to-white"
            style={{ gridTemplateColumns: `repeat(${buckets.length}, minmax(0, 1fr))` }}>
            {buckets.map(bucket => <div key={bucket.label} className="flex h-full items-end justify-center gap-1">
              <span className="w-2/5 max-w-5 rounded-t-sm bg-violet-600" style={{ height: `${bucket.created / max * 100}%` }} />
              <span className="w-2/5 max-w-5 rounded-t-sm bg-teal-600" style={{ height: `${bucket.completed / max * 100}%` }} />
            </div>)}
          </div>
          <div className="grid gap-1 pt-2 text-center text-[10px] text-slate-600"
            style={{ gridTemplateColumns: `repeat(${buckets.length}, minmax(0, 1fr))` }}>
            {buckets.map(bucket => <span key={bucket.label}>{bucket.label}</span>)}
          </div>
        </div>
        <table className="sr-only">
          <caption>Audited task activity by period start, UTC</caption>
          <thead><tr><th scope="col">Start</th><th scope="col">Created</th><th scope="col">Completion transitions</th></tr></thead>
          <tbody>{buckets.map(bucket => <tr key={bucket.label}><th scope="row">{bucket.label}</th>
            <td>{bucket.created}</td><td>{bucket.completed}</td></tr>)}</tbody>
        </table>
      </>
    );
  }
  return (
    <DashboardPanel title="Task trends" Icon={ChartNoAxesCombined} description="Task creation and recorded completion transitions, UTC.">
      <label className="mt-3 flex max-w-fit items-center gap-2 text-xs font-semibold text-slate-700">
        Trend date range
        <select className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm" value={range}
          onChange={event => setRange(Number(event.target.value))}>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </select>
      </label>
      <DashboardPanelState state={trend.isPending ? "loading" : trend.isError ? "error" : "ready"}
        name="task trends" empty="No recorded task creation or completion activity in this range.">
        {chart}
      </DashboardPanelState>
      {trend.isError && <button type="button" className="owner-text-link mt-2" onClick={() => void trend.refetch()}>Retry trends</button>}
    </DashboardPanel>
  );
}
