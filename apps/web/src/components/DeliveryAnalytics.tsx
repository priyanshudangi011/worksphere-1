import { ChartNoAxesCombined } from "lucide-react";
import { ModuleHeading } from "./DashboardOverview";
import type { ReactNode } from "react";

type CycleTime = {
  completed_with_cycle_time: number;
  average_cycle_time_hours: number | null;
};

export type AnalyticsSummary = CycleTime & {
  project_count: number;
  active_project_count: number;
  task_count: number;
  completed_task_count: number;
  overdue_task_count: number;
  task_completion_rate: number;
  workload_by_assignee: (CycleTime & {
    assignee_id: string | null;
    task_count: number;
    open_task_count: number;
    completed_task_count: number;
    overdue_task_count: number;
  })[];
};

export type AnalyticsState =
  | { status: "loading" | "error" }
  | { status: "ready"; summary: AnalyticsSummary };

function cycleTimeLabel(average: number | null) {
  return average === null ? "No timing data" : `${average.toLocaleString(undefined, { maximumFractionDigits: 2 })} h`;
}

export function DeliveryAnalytics({ state, assigneeNames, onRefresh, backgroundRefresh }: {
  state: AnalyticsState;
  assigneeNames: ReadonlyMap<string, string>;
  onRefresh: () => void;
  backgroundRefresh?: ReactNode;
}) {
  const summary = state.status === "ready" ? state.summary : null;
  // The currently deployed API might still return the original summary fields.
  const workload = summary && Array.isArray(summary.workload_by_assignee) ? summary.workload_by_assignee : null;

  return (
    <section id="reports" aria-labelledby="delivery-analytics-title" aria-busy={state.status === "loading"}
      className="owner-card min-w-0 p-5 sm:p-6">
      <ModuleHeading id="delivery-analytics-title" title="Delivery analytics" Icon={ChartNoAxesCombined} description="Completion, overdue work, and assignee workload." actions={<button type="button" onClick={onRefresh} disabled={state.status === "loading"}
          className="owner-quick-action disabled:opacity-50">
          {state.status === "error" ? "Retry analytics" : "Refresh analytics"}
        </button>} />
      {backgroundRefresh}
      {state.status === "loading" && <p role="status" className="mt-4 text-sm text-slate-600">Loading analytics…</p>}
      {state.status === "error" && <p role="alert" className="mt-4 text-sm text-red-700">Unable to load delivery analytics.</p>}
      {summary && (
        <>
          <dl className="mt-4 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <div className="rounded-xl bg-violet-50/75 p-3"><dt>Active projects</dt><dd className="font-semibold">{summary.active_project_count}</dd></div>
            <div className="rounded-xl bg-violet-50/75 p-3"><dt>Overdue tasks</dt><dd className="font-semibold">{summary.overdue_task_count}</dd></div>
            <div className="rounded-xl bg-violet-50/75 p-3"><dt>Completion</dt><dd className="font-semibold">{summary.task_completion_rate}%</dd></div>
            {workload && (
              <div className="rounded-xl bg-violet-50/75 p-3">
                <dt>Average cycle time</dt>
                <dd className="font-semibold">{cycleTimeLabel(summary.average_cycle_time_hours)}</dd>
                <dd className="text-slate-600">Timed completions: {summary.completed_with_cycle_time}</dd>
              </div>
            )}
          </dl>
          <h3 id="analytics-workload-title" className="mt-6 text-sm font-semibold">Workload by assignee</h3>
          {!workload && <p role="status" className="mt-2 text-sm text-slate-600">Workload and cycle-time metrics are unavailable.</p>}
          {workload?.length === 0 && <p role="status" className="mt-2 text-sm text-slate-600">No tasks to report.</p>}
          {!!workload?.length && (
            <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200"
              role="region" aria-labelledby="analytics-workload-title" tabIndex={0}>
              <table aria-labelledby="analytics-workload-title" className="w-full min-w-[40rem] text-left text-sm">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    {["Assignee", "Total", "Open", "Completed", "Overdue", "Avg. cycle time", "Timed"].map((label) => (
                      <th key={label} scope="col" className="px-3 py-2 font-medium">{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {workload.map((row) => (
                    <tr key={row.assignee_id ?? "unassigned"} className="tabular-nums">
                      <th scope="row" className="max-w-48 break-all px-3 py-2 font-medium">
                        {row.assignee_id === null ? "Unassigned" : assigneeNames.get(row.assignee_id) ?? row.assignee_id}
                      </th>
                      <td className="px-3 py-2">{row.task_count}</td>
                      <td className="px-3 py-2">{row.open_task_count}</td>
                      <td className="px-3 py-2">{row.completed_task_count}</td>
                      <td className="px-3 py-2">{row.overdue_task_count}</td>
                      <td className="px-3 py-2">{cycleTimeLabel(row.average_cycle_time_hours)}</td>
                      <td className="px-3 py-2">{row.completed_with_cycle_time}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
