"use client";

import { Activity, CalendarDays, ChartNoAxesCombined, CheckCircle2, ClipboardList, Flag, FolderKanban, Users } from "lucide-react";
import { useRecentAuditActivity } from "./AuditActivityPanel";
import type { AnalyticsState } from "./DeliveryAnalytics";
import { DashboardMetrics, DashboardPanel, DashboardPanelState, StatusPill, type OverviewState } from "./DashboardOverview";

type OverviewTask = {
  id: string; projectId: string; title: string; status: string; priority: string;
  updatedAt?: string; dueAt: string | null; assigneeId: string | null; assignee: { name: string } | null;
};
type OverviewProject = { id: string; name: string; status: string };

const dates = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function dateLabel(value: string | null | undefined) {
  return value && Number.isFinite(Date.parse(value)) ? dates.format(new Date(value)) : null;
}

function label(value: string) {
  const readable = value.toLowerCase().replace(/[_.]+/g, " ");
  return readable[0]?.toUpperCase() + readable.slice(1);
}

export function WorkOverview({ role, userId, projects, tasks, state, projectsAvailable, onSelectProject, onRetry }: {
  role: "PROJECT_MANAGER" | "TEAM_MEMBER"; userId: string; projects: OverviewProject[];
  tasks: OverviewTask[]; state: OverviewState; projectsAvailable: boolean;
  onSelectProject?: (id: string) => void; onRetry?: () => void;
}) {
  const manager = role === "PROJECT_MANAGER";
  const visibleTasks = manager ? tasks : tasks.filter(task => task.assigneeId === userId);
  const projectNames = new Map(projects.map(project => [project.id, project.name]));
  const completed = visibleTasks.filter(task => task.status === "DONE").length;
  const open = visibleTasks.filter(task => task.status !== "DONE");
  const upcoming = open.filter(task => dateLabel(task.dueAt))
    .sort((left, right) => Date.parse(left.dueAt!) - Date.parse(right.dueAt!));
  const recent = visibleTasks.filter(task => dateLabel(task.updatedAt))
    .sort((left, right) => Date.parse(right.updatedAt!) - Date.parse(left.updatedAt!)).slice(0, 4);
  const workload = new Map<string | null, { name: string; count: number }>();
  for (const task of open) {
    const previous = workload.get(task.assigneeId);
    workload.set(task.assigneeId, {
      name: task.assignee?.name ?? (task.assigneeId ? "Name unavailable" : "Unassigned"),
      count: (previous?.count ?? 0) + 1
    });
  }
  const busiest = [...workload.entries()].sort((left, right) => right[1].count - left[1].count).slice(0, 5);
  const metric = (count: number) => state === "ready" ? count : undefined;
  const scope = manager ? "Across visible projects" : "Assigned to you in visible projects";
  const loading = state === "loading";
  const primaryTasks = upcoming.slice(0, 4);
  const taskRows = (rows: OverviewTask[], date: "dueAt" | "updatedAt") => (
    <ul className="mt-3 divide-y divide-slate-100 text-sm">
      {rows.map(task => <li key={task.id} className="flex flex-wrap justify-between gap-x-3 gap-y-1 py-3">
        <div className="min-w-0">
          <p className="break-words font-medium">{task.title}</p>
          <p className="break-words text-xs text-slate-600">{projectNames.get(task.projectId)} · {label(task.priority)} priority</p>
        </div>
        <div className="text-xs text-slate-600 sm:text-right">
          <p><StatusPill status={task.status} /></p>
          <time dateTime={task[date] ?? undefined}>{dateLabel(task[date])}</time>
        </div>
      </li>)}
    </ul>
  );

  return (
    <div className="space-y-4">
      <DashboardMetrics label={manager ? "Project manager summary" : "My work summary"} metrics={[
        manager ? { label: "Visible projects", value: projectsAvailable ? projects.length : undefined, Icon: FolderKanban }
          : { label: "Assigned tasks", value: metric(visibleTasks.length), Icon: ClipboardList, scope, loading },
        { label: "Open tasks", value: metric(open.length), Icon: ClipboardList, scope, loading },
        { label: "Completed tasks", value: metric(completed), Icon: CheckCircle2, tone: "bg-emerald-100 text-emerald-700", scope, loading },
        manager ? { label: "Blocked tasks", value: metric(open.filter(task => task.status === "BLOCKED").length), Icon: Flag, tone: "bg-amber-100 text-amber-800", scope, loading }
          : { label: "Open tasks with a due date", value: metric(upcoming.length), Icon: CalendarDays, tone: "bg-amber-100 text-amber-800", scope, loading }
      ]} />
      <div className="grid gap-4 lg:grid-cols-2">
        {manager ? <DashboardPanel title="Team workload" Icon={Users} description="Up to five assignment groups with the most open tasks across visible projects."
          link={{ href: "#team", label: "View team progress" }}>
          <DashboardPanelState state={state} name="team workload" empty="No open tasks across your visible projects." onRetry={onRetry}>
            {busiest.length ? <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {busiest.map(([id, group]) => <li key={id ?? "unassigned"} className="flex justify-between gap-3 py-3">
                <span className="min-w-0 break-words font-medium">{group.name}</span>
                <span className="shrink-0 text-slate-600">{group.count} open</span>
              </li>)}
            </ul> : null}
          </DashboardPanelState>
        </DashboardPanel> : <DashboardPanel title="Next due tasks" Icon={CalendarDays} description="Your earliest open deadlines, including overdue work."
          link={{ href: "#calendar", label: "View calendar" }}>
          <DashboardPanelState state={state} name="due tasks" empty="You have no open tasks with due dates." onRetry={onRetry}>
            {primaryTasks.length ? taskRows(primaryTasks, "dueAt") : null}
          </DashboardPanelState>
        </DashboardPanel>}
        <DashboardPanel title="Recent task updates" Icon={Activity}
          description={manager ? "Latest updates across visible projects." : "Latest updates on tasks assigned to you."}
          link={{ href: "#tasks", label: manager ? "Manage tasks" : "See assigned work" }}>
          <DashboardPanelState state={state} name="task activity" empty="No task updates to show." onRetry={onRetry}>
            {recent.length ? taskRows(recent, "updatedAt") : null}
          </DashboardPanelState>
        </DashboardPanel>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
      <DashboardPanel title={manager ? "Project portfolio" : "My projects"} Icon={FolderKanban}
        description="Up to four projects you can access."
        link={{ href: "#projects", label: manager ? "Manage projects" : "Browse projects" }}>
        <DashboardPanelState state={projectsAvailable ? "ready" : "error"} name="projects" empty="No projects to show.">
          {projects.length ? <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {projects.slice(0, 4).map(project => <li key={project.id} className="flex flex-wrap justify-between gap-2 py-3">
              {onSelectProject ? <a className="owner-text-link break-words" href="#projects" onClick={() => onSelectProject(project.id)}>{project.name}</a>
                : <span className="break-words font-medium">{project.name}</span>}
              <StatusPill status={project.status} />
            </li>)}
          </ul> : null}
        </DashboardPanelState>
      </DashboardPanel>
      <DashboardPanel title={manager ? "Delivery progress" : "My task progress"} Icon={ChartNoAxesCombined}
        description={scope} link={{ href: manager ? "#reports" : "#tasks", label: manager ? "Review delivery analytics" : "Open my tasks" }}>
        <DashboardPanelState state={state} name="task progress" empty="No tasks to measure yet." onRetry={onRetry}>
          {visibleTasks.length ? <div className="mt-4 rounded-xl bg-violet-50 p-4">
            <p className="flex flex-wrap items-baseline gap-2 text-sm text-slate-700">
              <strong className="text-2xl font-semibold tabular-nums text-violet-900">{Math.round(completed / visibleTasks.length * 100)}%</strong>
              <span>{completed} of {visibleTasks.length} complete</span>
            </p>
            <progress aria-label="Tasks completed" value={completed} max={visibleTasks.length}
              className="mt-3 block h-2 w-full accent-violet-700" />
          </div> : null}
        </DashboardPanelState>
      </DashboardPanel>
      </div>
    </div>
  );
}

export function AuditorOverview({ organizationPath, analytics, revision }: {
  organizationPath: string; analytics: AnalyticsState; revision: number;
}) {
  const activity = useRecentAuditActivity(organizationPath, revision);
  const summary = analytics.status === "ready" ? analytics.summary : undefined;
  const activityState = activity.isError ? "error" : activity.isPending ? "loading" : "ready";
  return (
    <div className="space-y-4">
      <DashboardMetrics label="Auditor summary" metrics={[
        { label: "Reported projects", value: summary?.project_count, Icon: FolderKanban, loading: analytics.status === "loading" },
        { label: "Reported tasks", value: summary?.task_count, Icon: ClipboardList, loading: analytics.status === "loading" },
        { label: "Completed tasks", value: summary?.completed_task_count, Icon: CheckCircle2, loading: analytics.status === "loading" },
        { label: "Audit events", value: activity.data?.pagination?.total, Icon: Activity, loading: activity.isPending }
      ]} />
      <DashboardPanel title="Recent audit events" Icon={Activity} description="Up to four of the latest events in this organization."
        link={{ href: "#audit-logs", label: "Filter audit logs" }}>
        <DashboardPanelState state={activityState} name="audit activity" empty="No audit events recorded yet." onRetry={() => void activity.refetch()}>
          {activity.data?.events.length ? <ol className="mt-3 divide-y divide-slate-100 text-sm">
            {activity.data.events.map(event => <li key={event.id} className="flex flex-wrap justify-between gap-2 py-3">
              <div className="min-w-0 break-words"><p className="font-medium">{label(event.action)}</p>
                <p className="text-xs text-slate-600">{event.actor?.name ?? "No actor recorded"}</p></div>
              <time className="text-xs text-slate-600" dateTime={event.createdAt}>{dateLabel(event.createdAt)}</time>
            </li>)}
          </ol> : null}
        </DashboardPanelState>
      </DashboardPanel>
      <DashboardPanel title="Reporting and evidence" Icon={ChartNoAxesCombined}
        description="Read-only reports for this organization.">
        <div className="mt-3 flex flex-wrap gap-2">
          <a href="#reports" className="owner-quick-action"><ChartNoAxesCombined size={16} aria-hidden="true" /> Open delivery reports</a>
          <a href="#activity" className="owner-quick-action"><Activity size={16} aria-hidden="true" /> Open audit activity</a>
        </div>
      </DashboardPanel>
    </div>
  );
}
