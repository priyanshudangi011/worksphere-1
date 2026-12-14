"use client";

import { Activity, ArrowDownRight, CalendarDays, CheckCircle2, ClipboardList, FolderKanban, Layers3, MailPlus, Plus, Workflow } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiRequest } from "@/lib/api";
import { useRecentAuditActivity } from "./AuditActivityPanel";
import { DashboardMetrics, DashboardPanel } from "./DashboardOverview";
import { OwnerTaskTrends } from "./OwnerTaskTrends";
import type { AnalyticsState } from "./DeliveryAnalytics";

const statuses = [
  ["PLANNING", "Planning", "bg-violet-200", "#ddd6fe"],
  ["ACTIVE", "Active", "bg-violet-600", "#7c3aed"],
  ["ON_HOLD", "On hold", "bg-amber-400", "#fbbf24"],
  ["COMPLETED", "Completed", "bg-emerald-500", "#10b981"],
  ["ARCHIVED", "Archived", "bg-slate-400", "#94a3b8"]
] as const;

type Project = { id: string; name: string; status: typeof statuses[number][0]; dueAt?: string | null; _count?: { tasks: number } };
type Task = { id: string; title: string; status: string; updatedAt?: string; priority?: string;
  assignee?: { name: string } | null; dueAt?: string | null };
type TaskPreview = { status: "loading" | "error" } | { status: "ready"; tasks: Task[] };

const dateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

function formatDate(value: string) {
  const timestamp = new Date(value);
  return Number.isFinite(timestamp.getTime()) ? dateFormat.format(timestamp) : "";
}

function humanize(value: string) {
  const text = value.toLowerCase().replace(/[._]+/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function OwnerOverview({ organizationPath, projects, project, taskPreview, analytics, workspaceAvailable, revision, onProjectSelect }: {
  organizationPath: string;
  projects: Project[];
  project?: Project;
  taskPreview: TaskPreview;
  analytics: AnalyticsState;
  workspaceAvailable: boolean;
  revision: number;
  onProjectSelect?: (id: string) => void;
}) {
  const activity = useRecentAuditActivity(organizationPath, revision);
  const [today] = useState(() => Math.floor(Date.now() / 86_400_000) * 86_400_000);
  const overviewProjects = projects.slice(0, 5);
  const projectIds = overviewProjects.map(item => item.id).join(",");
  const progress = useQuery({
    queryKey: ["owner-project-progress", organizationPath, projectIds, revision],
    queryFn: ({ signal }) => apiRequest<{ progress: { projectId: string; status: string; count: number }[] }>(
      `${organizationPath}/analytics/project-progress?${new URLSearchParams({ projectIds })}`, { signal, cache: "no-store" }
    ),
    enabled: workspaceAvailable && Boolean(projectIds),
    retry: false,
    gcTime: 60_000
  });
  const progressByProject = new Map<string, { total: number; completed: number }>();
  for (const item of progress.data?.progress ?? []) {
    const count = progressByProject.get(item.projectId) ?? { total: 0, completed: 0 };
    progressByProject.set(item.projectId, { total: count.total + item.count,
      completed: count.completed + (item.status === "DONE" ? item.count : 0) });
  }
  const summary = analytics.status === "ready" ? analytics.summary : null;
  const metrics = [
    { label: "Total projects", value: workspaceAvailable ? projects.length : null, Icon: FolderKanban, tone: "bg-violet-100 text-violet-700" },
    { label: "Total tasks", value: summary?.task_count, loading: analytics.status === "loading", Icon: ClipboardList, tone: "bg-indigo-100 text-indigo-700" },
    { label: "Completed tasks", value: summary?.completed_task_count, loading: analytics.status === "loading", Icon: CheckCircle2, tone: "bg-emerald-100 text-emerald-700" },
    { label: "Overdue tasks", value: summary?.overdue_task_count, loading: analytics.status === "loading", Icon: CalendarDays, tone: "bg-amber-100 text-amber-800" }
  ];
  const distribution = statuses.map(([status, label, color, hex]) => ({
    label, color, hex, count: projects.filter(item => item.status === status).length
  }));
  const segments = distribution.flatMap(({ hex, count }, index) => {
    if (!count) return [];
    const start = distribution.slice(0, index).reduce((sum, item) => sum + item.count, 0);
    return `${hex} ${start / projects.length * 100}% ${(start + count) / projects.length * 100}%`;
  });
  const recent = taskPreview.status === "ready"
    ? taskPreview.tasks.filter(task => task.updatedAt && Number.isFinite(Date.parse(task.updatedAt)))
      .sort((first, second) => Date.parse(second.updatedAt!) - Date.parse(first.updatedAt!)).slice(0, 4)
    : [];
  const deadlines = [
    ...projects.filter(item => item.dueAt && !["COMPLETED", "ARCHIVED"].includes(item.status))
      .map(item => ({ id: item.id, label: item.name, due: item.dueAt!, projectId: item.id, target: "projects" })),
    ...(taskPreview.status === "ready" && project ? taskPreview.tasks.filter(item => item.dueAt && item.status !== "DONE")
      .map(item => ({ id: item.id, label: item.title, due: item.dueAt!, projectId: project.id, target: "tasks" })) : [])
  ].filter(item => Number.isFinite(Date.parse(item.due))).sort((a, b) => Date.parse(a.due) - Date.parse(b.due)).slice(0, 5);

  return (
    <div className="space-y-6">
      <DashboardMetrics label="Organization summary" metrics={metrics} />
      <nav aria-label="Owner quick actions" className="flex flex-wrap gap-2">
        <a className="inline-flex items-center gap-2 rounded-lg bg-violet-700 px-3 py-2 text-sm font-semibold text-white hover:bg-violet-800" href="#projects">
          <Plus size={16} aria-hidden="true" /> Create project
        </a>
        {project && <a className="owner-quick-action" href="#tasks"><ClipboardList size={16} aria-hidden="true" /> Create task</a>}
        <a className="owner-quick-action" href="#invitations"><MailPlus size={16} aria-hidden="true" /> Invite member</a>
        <a className="owner-quick-action" href="#workflows"><Workflow size={16} aria-hidden="true" /> Configure workflow</a>
      </nav>
      <div className="grid min-w-0 gap-4 xl:grid-cols-[1.45fr_1fr]">
        <OwnerTaskTrends organizationPath={organizationPath} revision={revision} />
        <section aria-labelledby="owner-project-progress" className="owner-card p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Layers3 size={19} className="text-violet-700" aria-hidden="true" />
            <h2 id="owner-project-progress" className="text-base font-semibold">Project progress</h2>
          </div>
          <p className="mt-1.5 text-sm text-slate-600">Projects by current status</p>
          {!workspaceAvailable ? <p role="alert" className="owner-empty mt-5">Project progress is unavailable.</p>
            : !projects.length ? <p className="owner-empty mt-5">No projects to report yet.</p> : (
              <>
                <div aria-hidden="true" className="mx-auto mt-4 grid size-28 place-items-center rounded-full sm:size-32"
                  style={{ background: `conic-gradient(${segments.join(",")})` }}>
                  <div className="grid size-[72%] place-content-center rounded-full bg-white text-center">
                    <strong className="text-xl font-semibold">{projects.length}</strong>
                    <span className="text-[11px] text-slate-600">projects</span>
                  </div>
                </div>
                <ul className="mt-5 grid gap-x-6 gap-y-3 text-sm min-[420px]:grid-cols-2">
                  {distribution.map(item => (
                    <li key={item.label} className="flex items-center gap-2 text-slate-600">
                      <span className={`size-2.5 rounded-full ${item.color}`} aria-hidden="true" />
                      {item.label}<strong className="ml-auto tabular-nums text-slate-900">{item.count} <span className="font-normal text-slate-600">({Math.round(item.count / projects.length * 100)}%)</span></strong>
                    </li>
                  ))}
                </ul>
              </>
            )}
        </section>
      </div>
      <div className="grid min-w-0 gap-4 xl:grid-cols-[1.45fr_1fr]">
        <DashboardPanel title="Projects overview" Icon={FolderKanban} description="Up to five projects with their recorded status and due date."
          link={{ href: "#projects", label: "Manage projects" }}>
          {!workspaceAvailable ? <p className="owner-empty mt-4" role="alert">Projects are unavailable.</p>
            : !projects.length ? <p className="owner-empty mt-4">No projects yet.</p> : (
              <ul className="mt-3 divide-y divide-slate-100">
                {overviewProjects.map(item => {
                  const totals = progressByProject.get(item.id);
                  const completion = progress.isError ? "Progress unavailable" : progress.isPending ? "Loading progress…"
                    : totals?.total ? `${Math.round(totals.completed / totals.total * 100)}% of tasks complete` : "No tasks";
                  return <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div className="min-w-0">
                    <a href="#projects" onClick={() => onProjectSelect?.(item.id)} className="break-words text-sm font-semibold text-violet-800 hover:underline">{item.name}</a>
                    <p className="text-xs text-slate-600">{item.dueAt ? `Due ${formatDate(item.dueAt)}` : "No due date"}</p>
                  </div>
                  <div className="text-right text-xs text-slate-600">
                    <span className="rounded-full bg-violet-50 px-2 py-1 font-medium text-violet-800">{humanize(item.status)}</span>
                    <p className="mt-1">{completion}</p>
                  </div>
                </li>; })}
              </ul>
            )}
          {progress.isError && <button type="button" className="owner-text-link mt-3" onClick={() => void progress.refetch()}>Retry project progress</button>}
        </DashboardPanel>
        <section aria-labelledby="owner-activity" className="owner-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity size={19} className="text-violet-700" aria-hidden="true" />
              <h2 id="owner-activity" className="text-base font-semibold">Recent activity</h2>
            </div>
            <a className="owner-text-link" href="#activity">Audit log <ArrowDownRight size={14} aria-hidden="true" /></a>
          </div>
          {activity.isPending ? <p role="status" className="owner-empty mt-5">Loading activity…</p>
            : activity.isError ? <div className="owner-empty mt-5" role="alert">
              Activity is unavailable. <button className="owner-text-link" onClick={() => void activity.refetch()}>Retry activity</button>
            </div> : !activity.data?.events.length ? <p className="owner-empty mt-5">No activity recorded yet.</p> : (
              <ol className="mt-3 divide-y divide-slate-100">
                {activity.data.events.map(event => (
                  <li key={event.id} className="flex items-start justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0 break-words">
                      <p className="font-medium">{humanize(event.action)}</p>
                      <p className="text-xs text-slate-600">{event.actor?.name ?? "No actor recorded"}</p>
                    </div>
                    <time className="shrink-0 text-xs text-slate-600" dateTime={event.createdAt}>{formatDate(event.createdAt)}</time>
                  </li>
                ))}
              </ol>
            )}
        </section>
      </div>
      <div className="grid min-w-0 gap-4 xl:grid-cols-[1.45fr_1fr]">
      <section aria-labelledby="owner-recent-tasks" className="owner-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="owner-recent-tasks" className="text-base font-semibold">Recent task updates</h2>
          <a className="owner-text-link" href="#tasks">View tasks <ArrowDownRight size={14} aria-hidden="true" /></a>
        </div>
        {project && <p className="mt-1.5 break-words text-sm text-slate-600">{project.name} · From the currently loaded tasks</p>}
        {!project ? <p className="owner-empty mt-4">Select a project to see its task updates.</p>
          : taskPreview.status === "loading" ? <p role="status" className="owner-empty mt-4">Loading task updates…</p>
          : taskPreview.status === "error" ? <p role="alert" className="owner-empty mt-4">Task updates are unavailable.</p>
          : !recent.length ? <p className="owner-empty mt-4">No task updates to show.</p> : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {recent.map(task => (
                <li key={task.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0 break-words">
                    <span className="font-medium">{task.title}</span>
                    <p className="text-xs text-slate-600">{[task.priority && `${humanize(task.priority)} priority`, task.assignee?.name ?? "Unassigned",
                      task.dueAt && `Due ${formatDate(task.dueAt)}`].filter(Boolean).join(" · ")}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-800">{humanize(task.status)}</span>
                </li>
              ))}
            </ul>
          )}
      </section>
      <DashboardPanel title="Upcoming deadlines" Icon={CalendarDays} description="Open projects and the selected project’s loaded tasks, earliest first.">
        {!workspaceAvailable ? <p role="alert" className="owner-empty mt-4">Deadlines are unavailable.</p>
          : !deadlines.length ? <p className="owner-empty mt-4">No deadlines in the available records.</p> : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {deadlines.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <a href={`#${item.target}`} onClick={() => onProjectSelect?.(item.projectId)}
                  className="min-w-0 break-words font-medium text-violet-800 hover:underline">{item.label}</a>
                <time dateTime={item.due} className={Date.parse(item.due) < today ? "text-rose-800" : "text-slate-600"}>
                  {Date.parse(item.due) < today ? "Overdue · " : ""}{formatDate(item.due)}
                </time>
              </li>)}
            </ul>
          )}
        {project && taskPreview.status !== "ready" && <p className="mt-3 text-xs text-slate-600">
          {taskPreview.status === "loading" ? "Loading task deadlines…" : "Task deadlines are unavailable."}
        </p>}
      </DashboardPanel>
      </div>
    </div>
  );
}
