import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DeliveryAnalytics, type AnalyticsState, type AnalyticsSummary } from "./DeliveryAnalytics";

const summary: AnalyticsSummary = {
  project_count: 1,
  active_project_count: 1,
  task_count: 3,
  completed_task_count: 2,
  overdue_task_count: 1,
  task_completion_rate: 66.67,
  average_cycle_time_hours: 0,
  completed_with_cycle_time: 1,
  workload_by_assignee: [
    {
      assignee_id: "member-a",
      task_count: 1,
      open_task_count: 0,
      completed_task_count: 1,
      overdue_task_count: 0,
      average_cycle_time_hours: 0,
      completed_with_cycle_time: 1
    },
    {
      assignee_id: null,
      task_count: 2,
      open_task_count: 1,
      completed_task_count: 1,
      overdue_task_count: 1,
      average_cycle_time_hours: null,
      completed_with_cycle_time: 0
    }
  ]
};

function render(state: AnalyticsState, assigneeNames = new Map([["member-a", "Avery"]])) {
  return renderToStaticMarkup(
    <DeliveryAnalytics state={state} assigneeNames={assigneeNames} onRefresh={vi.fn()} />
  );
}

describe("delivery analytics", () => {
  it("renders named and unassigned workload with distinct zero and missing cycle times", () => {
    const html = render({ status: "ready", summary });

    expect(html).toContain("Avery");
    expect(html).not.toContain("member-a");
    expect(html).toContain("Unassigned");
    expect(html).toContain(">0 h<");
    expect(html).toContain(">No timing data<");
    expect(html).toContain("Timed completions: 1");
    expect(html).toContain('scope="row"');
    expect(html).toContain("overflow-x-auto");
  });

  it("can identify an assignee when their name is unavailable in the workspace data", () => {
    expect(render({ status: "ready", summary }, new Map())).toContain("member-a");
  });

  it("renders a loading announcement and disables refresh", () => {
    const html = render({ status: "loading" });
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('disabled=""');
    expect(html).toContain("Loading analytics");
    expect(html).not.toContain("<table");
  });

  it("renders a retryable error without displaying metrics", () => {
    const html = render({ status: "error" });
    expect(html).toContain('role="alert"');
    expect(html).toContain("Retry analytics");
    expect(html).not.toContain("<table");
  });

  it("renders an empty state for a successful summary with no workload", () => {
    const html = render({ status: "ready", summary: { ...summary, workload_by_assignee: [] } });
    expect(html).toContain("No tasks to report.");
    expect(html).not.toContain("<table");
  });

  it("retains basic delivery metrics when the older API omits workload fields", () => {
    const original = { ...summary } as Partial<AnalyticsSummary>;
    delete original.workload_by_assignee;
    delete original.average_cycle_time_hours;
    delete original.completed_with_cycle_time;

    const html = render({ status: "ready", summary: original as AnalyticsSummary });
    expect(html).toContain("66.67%");
    expect(html).toContain("Workload and cycle-time metrics are unavailable.");
    expect(html).not.toContain("No tasks to report.");
  });
});
