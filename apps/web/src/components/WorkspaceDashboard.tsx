"use client";

import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ProjectMembershipPanel, type ProjectMember } from "./ProjectMembershipPanel";
import { CollectionFilters, CollectionPagination, collectionParams, type CollectionQuery } from "./CollectionControls";
import { TaskParentPicker } from "./TaskParentPicker";
import { TaskDetails, type Task } from "./TaskDetails";
import {
  apiRequest,
  ApiRequestError,
  downloadFile,
  jsonBody,
  uploadFile
} from "@/lib/api";
import { roleLabels, type DashboardSession } from "@/lib/auth";
import { buildTaskCalendar, getAssignedTasksWithDueDates } from "@/lib/task-calendar";
import { OrganizationSettings } from "@/components/OrganizationSettings";
import { WorkflowManagement } from "@/components/WorkflowManagement";
import { AuditActivityPanel } from "@/components/AuditActivityPanel";
import { PlatformAdminDashboard } from "@/components/PlatformAdminDashboard";
import { DeliveryAnalytics, type AnalyticsState } from "@/components/DeliveryAnalytics";
import { useAnalyticsSummary } from "@/lib/analytics-query";
import { subscribeToWorkspace, type WorkspaceChange } from "@/lib/workspace-events";
import { QueuedAnalyticsRefresh } from "@/components/QueuedAnalyticsRefresh";
import { CalendarDays, ClipboardList, Flag, FolderKanban, Mail, Users } from "lucide-react";
import { WorkspaceNotifications, type WorkspaceNotification } from "./WorkspaceNotifications";
import { DashboardHeading, DashboardPanelState, ModuleHeading, StatusPill } from "@/components/DashboardOverview";
import { AuditorOverview, WorkOverview } from "@/components/RoleOverview";
import { OwnerOverview } from "@/components/OwnerOverview";
import { focusDashboardSection, useDashboardSection } from "@/lib/dashboard-section";

type Project = {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  status: "PLANNING" | "ACTIVE" | "ON_HOLD" | "COMPLETED" | "ARCHIVED";
  dueAt: string | null;
  _count: { tasks: number; milestones: number; members: number };
};

type OrganizationTask = Task & { projectId: string };

type Invitation = {
  id: string;
  email: string;
  role: string;
  status: string;
  expiresAt: string;
  createdAt: string;
};

type JobStatus = {
  jobs: Record<string, number>;
  outbox: Record<string, number>;
};

type OrganizationMember = {
  userId: string;
  role: string;
  user: { name: string; email: string };
};
type Team = {
  id: string;
  name: string;
  _count: { members: number };
  members: { userId: string; role: string; user: { name: string } }[];
};
type Attachment = { id: string; originalName: string; mimeType: string; sizeBytes: number };
type Milestone = {
  id: string;
  title: string;
  status: "PLANNED" | "IN_PROGRESS" | "COMPLETED" | "BLOCKED";
  dueAt: string | null;
};
type Comment = {
  id: string;
  body: string;
  createdAt: string;
  author: { id: string; name: string };
};

const taskStatuses: Task["status"][] = [
  "TODO",
  "IN_PROGRESS",
  "IN_REVIEW",
  "DONE",
  "BLOCKED"
];
const projectStatuses: Project["status"][] = [
  "PLANNING",
  "ACTIVE",
  "ON_HOLD",
  "COMPLETED",
  "ARCHIVED"
];

function dateLabel(value: string | null) {
  if (!value) {
    return "No due date";
  }
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));
}

function dateTimeInputValue(value: string | null) {
  if (!value) {
    return "";
  }
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function dateTimeIsoValue(value: string) {
  return value ? new Date(value).toISOString() : null;
}

function InlineError({ message }: { message: string }) {
  return message ? <p className="text-sm text-red-700" role="alert">{message}</p> : null;
}

function TaskAttachments({
  organizationPath,
  projectId,
  taskId
}: {
  organizationPath: string;
  projectId: string;
  taskId: string;
}) {
  const [open, setOpen] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) {
      return;
    }
    let active = true;
    apiRequest<{ attachments: Attachment[] }>(
      `${organizationPath}/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/attachments`
    )
      .then(({ attachments: items }) => {
        if (active) {
          setAttachments(items);
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(requestError instanceof Error ? requestError.message : "Unable to load attachments.");
        }
      });
    return () => {
      active = false;
    };
  }, [open, organizationPath, projectId, taskId]);

  return (
    <details
      className="w-full sm:w-auto"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer text-xs font-medium text-indigo-700">
        View attachments
      </summary>
      <InlineError message={error} />
      <ul className="mt-2 space-y-1">
        {attachments.map((attachment) => (
          <li key={attachment.id}>
            <button type="button"
              onClick={() => {
                setError("");
                void downloadFile(
                  `${organizationPath}/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/attachments/${encodeURIComponent(attachment.id)}/content`,
                  attachment.originalName
                ).catch((error: unknown) => setError(error instanceof Error ? error.message : "Unable to download the attachment."));
              }}
              className="text-xs text-indigo-700 underline">
              {attachment.originalName} ({Math.ceil(attachment.sizeBytes / 1024)} KB)
            </button>
          </li>
        ))}
        {!attachments.length && !error ? (
          <li className="text-xs text-slate-500">No uploaded files.</li>
        ) : null}
      </ul>
    </details>
  );
}

function TaskComments({
  organizationPath,
  projectId,
  taskId,
  readOnly
}: {
  organizationPath: string;
  projectId: string;
  taskId: string;
  readOnly: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [comments, setComments] = useState<Comment[]>([]);
  const [body, setBody] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) {
      return;
    }
    let active = true;
    apiRequest<{ comments: Comment[] }>(
      `${organizationPath}/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/comments`
    )
      .then(({ comments: items }) => {
        if (active) {
          setComments(items);
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(requestError instanceof Error ? requestError.message : "Unable to load comments.");
        }
      });
    return () => {
      active = false;
    };
  }, [open, organizationPath, projectId, taskId]);

  async function addComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      const { comment } = await apiRequest<{ comment: Comment }>(
        `${organizationPath}/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/comments`,
        { method: "POST", body: jsonBody({ body }) }
      );
      setComments((current) => [...current, comment]);
      setBody("");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to add comment.");
    }
  }

  return (
    <details className="w-full sm:w-auto" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-xs font-medium text-indigo-700">
        Comments
      </summary>
      <InlineError message={error} />
      <ul className="mt-2 max-h-40 space-y-2 overflow-y-auto">
        {comments.map((comment) => (
          <li key={comment.id} className="text-xs">
            <strong>{comment.author.name}</strong>: {comment.body}
          </li>
        ))}
        {!comments.length && !error ? (
          <li className="text-xs text-slate-500">No comments yet.</li>
        ) : null}
      </ul>
      {!readOnly && <form onSubmit={addComment} className="mt-2 flex gap-2">
        <label className="sr-only" htmlFor={`comment-${taskId}`}>Add a comment</label>
        <input
          id={`comment-${taskId}`}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          required
          maxLength={5000}
          placeholder="Write a comment"
          className="min-w-0 rounded border border-slate-200 px-2 py-1 text-xs"
        />
        <button className="rounded border border-slate-200 px-2 py-1 text-xs">Post</button>
      </form>}
    </details>
  );
}

function ProjectMilestones({
  organizationPath,
  projectId,
  canManage
}: {
  organizationPath: string;
  projectId: string;
  canManage: boolean;
}) {
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [loadState, setLoadState] = useState<"loading" | "error" | "ready">("loading");
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    apiRequest<{ milestones: Milestone[] }>(
      `${organizationPath}/projects/${encodeURIComponent(projectId)}/milestones`, { signal: controller.signal }
    )
      .then(({ milestones: items }) => {
        if (!controller.signal.aborted) {
          setMilestones(items);
          setLoadState("ready");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadState("error");
      });
    return () => controller.abort();
  }, [organizationPath, projectId, revision]);

  async function createMilestone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const { milestone } = await apiRequest<{ milestone: Milestone }>(
        `${organizationPath}/projects/${encodeURIComponent(projectId)}/milestones`,
        { method: "POST", body: jsonBody({ title }) }
      );
      setMilestones((current) => [...current, milestone]);
      setTitle("");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create milestone.");
    } finally { setPending(false); }
  }

  async function updateMilestone(milestone: Milestone, status: Milestone["status"]) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const { milestone: updated } = await apiRequest<{ milestone: Milestone }>(
        `${organizationPath}/projects/${encodeURIComponent(projectId)}/milestones/${encodeURIComponent(milestone.id)}`,
        { method: "PATCH", body: jsonBody({ status }) }
      );
      setMilestones((current) => current.map((item) => item.id === updated.id ? updated : item));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update milestone.");
    } finally { setPending(false); }
  }

  async function deleteMilestone(milestone: Milestone) {
    if (!window.confirm(`Delete the milestone "${milestone.title}"?`)) {
      return;
    }
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await apiRequest(
        `${organizationPath}/projects/${encodeURIComponent(projectId)}/milestones/${encodeURIComponent(milestone.id)}`,
        { method: "DELETE" }
      );
      setMilestones((current) => current.filter((item) => item.id !== milestone.id));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to delete milestone.");
    } finally { setPending(false); }
  }

  return (
    <section className="owner-card min-w-0 p-5 sm:p-6">
      <ModuleHeading title="Milestones" Icon={Flag} description="Track delivery checkpoints for the selected project." />
      <InlineError message={error} />
      {canManage && loadState === "ready" ? (
        <form onSubmit={createMilestone} className="mt-3 flex gap-2">
          <label className="sr-only" htmlFor={`milestone-${projectId}`}>Milestone title</label>
          <input
            id={`milestone-${projectId}`}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
            minLength={2}
            maxLength={200}
            placeholder="Add milestone"
            className="min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button disabled={pending} className="owner-quick-action disabled:opacity-50">Add</button>
        </form>
      ) : null}
      <DashboardPanelState state={loadState} name="milestones" empty="No milestones yet." onRetry={() => { setLoadState("loading"); setRevision(current => current + 1); }}>
      {milestones.length ? <ul className="mt-3 divide-y divide-slate-100">
        {milestones.map((milestone) => (
          <li key={milestone.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
            <span>{milestone.title}{milestone.dueAt ? ` · ${dateLabel(milestone.dueAt)}` : ""}</span>
            {canManage ? (
              <div className="flex items-center gap-2">
                <label className="sr-only" htmlFor={`milestone-status-${milestone.id}`}>Status for {milestone.title}</label>
                <select
                  id={`milestone-status-${milestone.id}`}
                  value={milestone.status}
                  disabled={pending}
                  onChange={(event) => void updateMilestone(milestone, event.target.value as Milestone["status"])}
                  className="rounded border border-slate-200 px-2 py-1 text-xs"
                >
                  {["PLANNED", "IN_PROGRESS", "COMPLETED", "BLOCKED"].map((status) => (
                    <option key={status}>{status}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => void deleteMilestone(milestone)}
                  className="text-xs font-medium text-red-700 hover:underline"
                  aria-label={`Delete milestone ${milestone.title}`}
                >
                  Delete
                </button>
              </div>
            ) : <StatusPill status={milestone.status} />}
          </li>
        ))}
      </ul> : null}
      </DashboardPanelState>
    </section>
  );
}

function taskDraft(task: Task) {
  return {
    title: task.title,
    description: task.description ?? "",
    priority: task.priority,
    assigneeId: task.assigneeId ?? "",
    parentId: task.parentId ?? "",
    dueAt: dateTimeInputValue(task.dueAt)
  };
}

type TaskDraft = ReturnType<typeof taskDraft>;

const taskDraftLabels: Record<keyof TaskDraft, string> = {
  title: "Title",
  description: "Description",
  priority: "Priority",
  assigneeId: "Assignee",
  parentId: "Parent task",
  dueAt: "Due date"
};

function changedTaskFields(base: TaskDraft, draft: TaskDraft) {
  return (Object.keys(draft) as (keyof TaskDraft)[]).filter((field) => draft[field] !== base[field]);
}

function TaskEditor({
  organizationPath,
  projectId,
  task,
  projectMembers,
  membersLoaded,
  possibleParents,
  onUpdated,
  onReloaded,
  onDeleted
}: {
  organizationPath: string;
  projectId: string;
  task: Task;
  projectMembers: ProjectMember[];
  membersLoaded: boolean;
  possibleParents?: readonly Task[];
  onUpdated: (task: Task) => void;
  onReloaded: (task: Task) => void;
  onDeleted: (taskId: string) => void;
}) {
  const [edit, setEdit] = useState<{ base: Task; draft: TaskDraft } | null>(null);
  const [conflict, setConflict] = useState(false);
  const [reconciled, setReconciled] = useState<(keyof TaskDraft)[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const base = edit?.base ?? task;
  const draft = edit?.draft ?? taskDraft(task);
  const changed = changedTaskFields(taskDraft(base), draft);
  const taskPath = `${organizationPath}/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(task.id)}`;

  function changeField<Field extends keyof TaskDraft>(field: Field, value: TaskDraft[Field]) {
    setEdit({ base, draft: { ...draft, [field]: value } });
  }

  async function saveTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (conflict || changed.length === 0) {
      return;
    }
    setSaving(true);
    setError("");
    try {
      const values = {
        title: draft.title.trim(),
        description: draft.description.trim() || null,
        priority: draft.priority,
        assigneeId: draft.assigneeId || null,
        parentId: draft.parentId || null,
        dueAt: dateTimeIsoValue(draft.dueAt)
      };
      const { task: updated } = await apiRequest<{ task: Task }>(taskPath, {
        method: "PATCH",
        body: jsonBody({
          ...Object.fromEntries(changed.map((field) => [field, values[field]])),
          version: base.version
        })
      });
      setEdit(null);
      setReconciled(null);
      onUpdated(updated);
    } catch (requestError) {
      if (requestError instanceof ApiRequestError && requestError.status === 409) {
        setConflict(true);
      }
      setError(requestError instanceof Error ? requestError.message : "Unable to update task.");
    } finally {
      setSaving(false);
    }
  }

  async function reloadTask() {
    setSaving(true);
    setError("");
    try {
      const { task: latest } = await apiRequest<{ task: Task }>(taskPath, { cache: "no-store" });
      const latestDraft = taskDraft(latest);
      const serverChanges = changedTaskFields(taskDraft(base), latestDraft);
      setEdit({
        base: latest,
        draft: { ...latestDraft, ...Object.fromEntries(changed.map((field) => [field, draft[field]])) }
      });
      setReconciled(changed.filter((field) => serverChanges.includes(field) && draft[field] !== latestDraft[field]));
      setConflict(false);
      onReloaded(latest);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to reload task.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteTask() {
    if (!window.confirm(`Delete the task "${task.title}" and its subtasks?`)) {
      return;
    }
    setSaving(true);
    setError("");
    try {
      await apiRequest(
        `${organizationPath}/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(task.id)}`,
        { method: "DELETE" }
      );
      onDeleted(task.id);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to delete task.");
      setSaving(false);
    }
  }

  return (
    <details className="w-full">
      <summary className="cursor-pointer text-xs font-medium text-indigo-700">Edit task</summary>
      <form onSubmit={saveTask} className="mt-3 grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
        <label className="text-xs font-medium text-slate-700">
          Title
          <input
            value={draft.title}
            disabled={saving}
            onChange={(event) => changeField("title", event.target.value)}
            required
            minLength={2}
            maxLength={200}
            className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          />
        </label>
        <label className="text-xs font-medium text-slate-700">
          Priority
          <select
            value={draft.priority}
            disabled={saving}
            onChange={(event) => changeField("priority", event.target.value as Task["priority"])}
            className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          >
            {["LOW", "MEDIUM", "HIGH", "URGENT"].map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-slate-700">
          Assignee
          <select
            value={draft.assigneeId}
            onChange={(event) => changeField("assigneeId", event.target.value)}
            disabled={saving || !membersLoaded}
            className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm disabled:opacity-60"
          >
            <option value="">Unassigned</option>
            {projectMembers.map((member) => (
              <option key={member.userId} value={member.userId}>{member.user.name} · {member.role.replaceAll("_", " ").toLowerCase()}</option>
            ))}
          </select>
        </label>
        {possibleParents && <TaskParentPicker collectionPath={`${organizationPath}/projects/${encodeURIComponent(projectId)}/tasks`}
          taskId={task.id} value={draft.parentId} disabled={saving}
          currentLabel={possibleParents.find(parent => parent.id === draft.parentId)?.title}
          onChange={id => changeField("parentId", id)} />}
        <label className="text-xs font-medium text-slate-700">
          Due date
          <input
            type="datetime-local"
            value={draft.dueAt}
            disabled={saving}
            onChange={(event) => changeField("dueAt", event.target.value)}
            className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          />
        </label>
        <label className="text-xs font-medium text-slate-700 sm:col-span-2">
          Description
          <textarea
            value={draft.description}
            disabled={saving}
            onChange={(event) => changeField("description", event.target.value)}
            maxLength={10000}
            rows={2}
            className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          />
        </label>
        {!membersLoaded ? <p className="text-xs text-slate-500" role="status">Loading project members…</p> : null}
        {error ? <p className="text-xs text-red-700 sm:col-span-2" role="alert">{error}</p> : null}
        {conflict ? (
          <button type="button" disabled={saving} onClick={() => void reloadTask()}
            className="text-left text-xs font-semibold text-indigo-700 sm:col-span-2">
            Reload latest task and review draft
          </button>
        ) : null}
        {reconciled && !conflict ? (
          <div className="text-xs text-slate-700 sm:col-span-2" role="status">
            <p>Latest task loaded. Review your draft before saving.</p>
            {reconciled.length ? (
              <ul className="list-disc pl-4">
                {reconciled.map((field) => (
                  <li key={field}>
                    {taskDraftLabels[field]} on server: {field === "assigneeId"
                      ? base.assignee?.name ?? "Unassigned"
                      : field === "parentId" ? (possibleParents?.find(parent => parent.id === base.parentId)?.title ?? (base.parentId ? "Parent outside loaded tasks" : "No parent"))
                      : taskDraft(base)[field] || "Empty"}
                  </li>
                ))}
              </ul>
            ) : null}
            <button type="button" disabled={saving} onClick={() => { setEdit(null); setReconciled(null); }}
              className="font-semibold text-indigo-700">
              Discard draft
            </button>
          </div>
        ) : null}
        <div className="flex gap-3 sm:col-span-2">
          <button
            disabled={saving || conflict || (!membersLoaded && changed.includes("assigneeId")) || changed.length === 0}
            className="rounded bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save task"}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void deleteTask()}
            className="text-xs font-semibold text-red-700 hover:underline disabled:opacity-60"
          >
            Delete task
          </button>
        </div>
      </form>
    </details>
  );
}

export function WorkspaceDashboard({ session, onUnreadChange }: {
  session: DashboardSession;
  onUnreadChange?: (unread: number | undefined) => void;
}) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectQuery, setProjectQuery] = useState<CollectionQuery>({ page: 1 });
  const [taskQueryState, setTaskQuery] = useState<{ projectId: string; query: CollectionQuery }>();
  const [taskPageKey, setTaskPageKey] = useState("");
  const [hasMoreTasks, setHasMoreTasks] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [statusActions, setStatusActions] = useState<
    Partial<Record<string, "saving" | "conflict" | "reloading">>
  >({});
  const [tasksProjectId, setTasksProjectId] = useState("");
  const [taskErrorProjectId, setTaskErrorProjectId] = useState("");
  const [organizationTasks, setOrganizationTasks] = useState<OrganizationTask[]>([]);
  const [organizationTasksError, setOrganizationTasksError] = useState("");
  const [organizationTasksLoaded, setOrganizationTasksLoaded] = useState(false);
  const [organizationTasksLoading, setOrganizationTasksLoading] = useState(false);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [notifications, setNotifications] = useState<WorkspaceNotification[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [organizationMembers, setOrganizationMembers] = useState<OrganizationMember[]>([]);
  const [detailSelection, setDetailSelection] = useState<{ projectId: string; taskId: string }>();
  const detailTrigger = useRef<HTMLButtonElement>(null);
  const [jobStatus, setJobStatus] = useState<JobStatus | null>(null);
  const [projectName, setProjectName] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskAssigneeId, setTaskAssigneeId] = useState("");
  const [taskDueAt, setTaskDueAt] = useState("");
  const [editingProject, setEditingProject] = useState(false);
  const [projectEditName, setProjectEditName] = useState("");
  const [projectEditDescription, setProjectEditDescription] = useState("");
  const [projectEditStatus, setProjectEditStatus] = useState<Project["status"]>("PLANNING");
  const [projectEditDueAt, setProjectEditDueAt] = useState("");
  const [invitationEmail, setInvitationEmail] = useState("");
  const [invitationRole, setInvitationRole] = useState("TEAM_MEMBER");
  const [teamName, setTeamName] = useState("");
  const [invitationToken, setInvitationToken] = useState("");
  const [resendingInvitationId, setResendingInvitationId] = useState("");
  const [loading, setLoading] = useState(true);
  const [workspaceLoadRevision, setWorkspaceLoadRevision] = useState(0);
  const [workspaceAvailable, setWorkspaceAvailable] = useState(false);
  const [removingMemberId, setRemovingMemberId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const organizationId = session.organizationId;
  const organizationPath = organizationId
    ? `/organizations/${encodeURIComponent(organizationId)}`
    : "";
  const canManage = session.role === "ORGANIZATION_OWNER" || session.role === "PROJECT_MANAGER";
  const isOwner = session.role === "ORGANIZATION_OWNER";
  const isAuditor = session.role === "AUDITOR";
  const section = useDashboardSection();
  const settingsSelected = isOwner && section === "organization-settings";
  const workflowsSelected = isOwner && section === "workflows";
  const canViewWorkflows = isOwner || session.role === "PROJECT_MANAGER";
  const canViewAudit = isOwner || session.role === "AUDITOR";

  const { query: analyticsQuery, invalidate: invalidateAnalytics, setSummary } = useAnalyticsSummary(session);
  const [projectRevision, setProjectRevision] = useState(0);
  const [taskRevision, setTaskRevision] = useState(0);
  const unreadCount = notifications.filter((notification) => !notification.readAt).length;

  useEffect(() => {
    onUnreadChange?.(workspaceAvailable ? unreadCount : undefined);
  }, [onUnreadChange, unreadCount, workspaceAvailable]);

  useEffect(() => {
    if (!loading && (section !== "overview" || window.location.hash)) {
      const frame = window.requestAnimationFrame(() => focusDashboardSection(section));
      return () => window.cancelAnimationFrame(frame);
    }
  }, [loading, section]);
  const receiveWorkspaceChange = useEffectEvent(({ projects, tasks }: WorkspaceChange) => {
    if (projects) {
      setProjectRevision((revision) => revision + 1);
    }
    if (tasks) {
      setTaskRevision((revision) => revision + 1);
    }
    if (projects || tasks) {
      void invalidateAnalytics();
    }
  });

  useEffect(() => {
    if (organizationPath && session.role !== "PLATFORM_ADMIN") {
      return subscribeToWorkspace(organizationPath, receiveWorkspaceChange);
    }
  }, [organizationPath, session.role]);

  useEffect(() => {
    let active = true;
    async function loadWorkspace() {
      setLoading(true);
      setError("");
      try {
        if (session.role === "PLATFORM_ADMIN") {
          const result = await apiRequest<JobStatus>("/admin/jobs");
          if (active) {
            setJobStatus(result);
          }
          return;
        }
        if (!organizationId) {
          throw new Error("Choose an organization to load its workspace.");
        }

        const [
          projectResult,
          notificationResult,
          teamResult,
          memberResult,
          invitationResult
        ] = await Promise.all([
          apiRequest<{ projects: Project[] }>(`${organizationPath}/projects`),
          apiRequest<{ notifications: WorkspaceNotification[] }>(
            `/notifications?organizationId=${encodeURIComponent(organizationId)}&pageSize=50`
          ),
          apiRequest<{ teams: Team[] }>(`${organizationPath}/teams`),
          isOwner
            ? apiRequest<{ members: OrganizationMember[] }>(`${organizationPath}/members`)
            : Promise.resolve({ members: [] }),
          isOwner
            ? apiRequest<{ invitations: Invitation[] }>(`${organizationPath}/invitations`)
            : Promise.resolve({ invitations: [] })
        ]);
        if (active) {
          setProjects(projectResult.projects);
          setSelectedProjectId((current) =>
            projectResult.projects.some((project) => project.id === current)
              ? current
              : projectResult.projects[0]?.id ?? ""
          );
          setNotifications(notificationResult.notifications);
          setTeams(teamResult.teams);
          setOrganizationMembers(memberResult.members);
          setInvitations(invitationResult.invitations);
          setWorkspaceAvailable(true);
        }
      } catch (requestError) {
        if (active) {
          setError(requestError instanceof Error ? requestError.message : "Unable to load workspace data.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }
    void loadWorkspace();
    return () => {
      active = false;
    };
  }, [organizationId, organizationPath, session.role, isOwner, workspaceLoadRevision]);

  useEffect(() => {
    if (!organizationPath || !projectRevision) {
      return;
    }
    const controller = new AbortController();
    void apiRequest<{ projects: Project[] }>(`${organizationPath}/projects`, {
      signal: controller.signal, cache: "no-store"
    }).then(({ projects: refreshed }) => {
      if (!controller.signal.aborted) {
        setProjects(refreshed);
        setSelectedProjectId(current => refreshed.some(project => project.id === current)
          ? current : refreshed[0]?.id ?? "");
      }
    }).catch(() => {});
    return () => controller.abort();
  }, [organizationPath, projectRevision]);

  useEffect(() => {
    if (!workspaceAvailable || !organizationPath || (session.role !== "TEAM_MEMBER" && session.role !== "PROJECT_MANAGER")) {
      return;
    }
    let active = true;
    const controller = new AbortController();
    async function loadOrganizationTasks() {
      setOrganizationTasksError("");
      if (!projects.length) {
        setOrganizationTasks([]);
        setOrganizationTasksLoaded(true);
        setOrganizationTasksLoading(false);
        return;
      }
      setOrganizationTasksLoading(true);
      setOrganizationTasksLoaded(false);
      try {
        const tasksByProject: OrganizationTask[][] = [];
        async function loadProjectTasks(project: Project) {
          const projectTasks: OrganizationTask[] = [];
          let page = 1;
          while (true) {
            const result = await apiRequest<{ tasks: Task[]; pagination?: { hasNext?: boolean } }>(
              `${organizationPath}/projects/${encodeURIComponent(project.id)}/tasks?page=${page}&pageSize=100`, { signal: controller.signal }
            );
            projectTasks.push(...result.tasks.map((task) => ({ ...task, projectId: project.id })));
            if (!(result.pagination?.hasNext ?? result.tasks.length === 100)) {
              return projectTasks;
            }
            page += 1;
          }
        }
        for (let index = 0; index < projects.length; index += 4) {
          tasksByProject.push(...await Promise.all(projects.slice(index, index + 4).map(loadProjectTasks)));
        }
        if (active) {
          setOrganizationTasks(tasksByProject.flat());
          setOrganizationTasksLoaded(true);
        }
      } catch (requestError) {
        if (active) {
          setOrganizationTasksError(requestError instanceof Error ? requestError.message : "Unable to load organization task progress.");
          setOrganizationTasks([]);
          setOrganizationTasksLoaded(false);
        }
      } finally {
        if (active) {
          setOrganizationTasksLoading(false);
        }
      }
    }
    void loadOrganizationTasks();
    return () => {
      active = false;
      controller.abort();
    };
  }, [organizationPath, projects, session.role, taskRevision, workspaceAvailable]);

  const projectTasksPath = `${organizationPath}/projects/${encodeURIComponent(selectedProjectId)}/tasks`;
  const taskQuery = taskQueryState?.projectId === selectedProjectId ? taskQueryState.query : { page: 1 };
  const taskFilterKey = collectionParams(taskQuery);
  const taskPageRequest = `${projectTasksPath}?${taskFilterKey}`;
  const tasksLoaded = tasksProjectId === selectedProjectId && taskPageKey === taskPageRequest;
  const projectPage = useQuery({
    queryKey: ["project-directory", organizationPath, projectQuery, projectRevision],
    queryFn: ({ signal }) => apiRequest<{ projects: Project[]; pagination: { hasNext: boolean } }>(
      `${organizationPath}/projects?${collectionParams(projectQuery)}`, { signal, cache: "no-store" }
    ),
    enabled: Boolean(organizationPath) && session.role !== "PLATFORM_ADMIN",
    retry: false,
    gcTime: 60_000
  });

  const ownerTaskPreview = useQuery({
    queryKey: ["owner-task-preview", projectTasksPath, taskRevision],
    queryFn: ({ signal }) => apiRequest<{ tasks: Task[] }>(`${projectTasksPath}?pageSize=100`, { signal }),
    enabled: isOwner && Boolean(organizationPath && selectedProjectId),
    retry: false,
    gcTime: 60_000
  });

  useEffect(() => {
    if (!organizationPath || !selectedProjectId) return;
    const controller = new AbortController();
    void apiRequest<{ tasks: Task[]; pagination: { hasNext: boolean } }>(taskPageRequest, { signal: controller.signal })
      .then(({ tasks: projectTasks, pagination }) => {
        if (controller.signal.aborted) return;
        setTasks(projectTasks);
        setTaskErrorProjectId("");
        setTasksProjectId(selectedProjectId);
        setTaskPageKey(taskPageRequest);
        setHasMoreTasks(pagination.hasNext);
      }).catch(() => {
        if (controller.signal.aborted) return;
        setTasks([]);
        setTaskErrorProjectId(selectedProjectId);
        setTasksProjectId(selectedProjectId);
        setTaskPageKey(taskPageRequest);
        setHasMoreTasks(false);
      });
    return () => controller.abort();
  }, [organizationPath, selectedProjectId, taskPageRequest, taskRevision]);

  function changeTaskQuery(query: CollectionQuery) {
    setTaskQuery({ projectId: selectedProjectId, query });
  }

  const projectMembersPath = `${organizationPath}/projects/${encodeURIComponent(selectedProjectId)}/members`;
  const roster = useQuery({
    queryKey: ["project-members", projectMembersPath],
    queryFn: ({ signal }) => apiRequest<{ members: ProjectMember[] }>(projectMembersPath, { signal, cache: "no-store" }),
    enabled: Boolean(organizationPath && selectedProjectId && canManage),
    retry: false
  });
  const projectMembers = roster.data?.members ?? [];
  const membersLoaded = roster.isSuccess;

  function closeTaskDetails() {
    setDetailSelection(undefined);
    window.requestAnimationFrame(() => detailTrigger.current?.focus());
  }

  function refreshTaskDetails() {
    setTaskRevision(revision => revision + 1);
    void invalidateAnalytics();
  }

  function startProjectEdit(project: Project) {
    setProjectEditName(project.name);
    setProjectEditDescription(project.description ?? "");
    setProjectEditStatus(project.status);
    setProjectEditDueAt(dateTimeInputValue(project.dueAt));
    setEditingProject(true);
  }

  async function updateProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationPath || !selectedProjectId) {
      return;
    }
    setError("");
    try {
      const { project } = await apiRequest<{ project: Project }>(
        `${organizationPath}/projects/${encodeURIComponent(selectedProjectId)}`,
        {
          method: "PATCH",
          body: jsonBody({
            name: projectEditName.trim(),
            description: projectEditDescription.trim() || null,
            status: projectEditStatus,
            dueAt: dateTimeIsoValue(projectEditDueAt)
          })
        }
      );
      setProjects((current) => current.map((item) => item.id === project.id ? project : item));
      setEditingProject(false);
      setNotice("Project updated.");
      setProjectRevision(revision => revision + 1);
      void invalidateAnalytics();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update project.");
    }
  }

  async function deleteProject() {
    if (!organizationPath || !selectedProject || !window.confirm(
      `Delete "${selectedProject.name}" and all its tasks and milestones?`
    )) {
      return;
    }
    setError("");
    try {
      await apiRequest(
        `${organizationPath}/projects/${encodeURIComponent(selectedProject.id)}`,
        { method: "DELETE" }
      );
      const remainingProjects = projects.filter((project) => project.id !== selectedProject.id);
      setProjects(remainingProjects);
      setSelectedProjectId(remainingProjects[0]?.id ?? "");
      setTasks([]);
      setTasksProjectId("");
      setNotice("Project deleted.");
      setProjectRevision(revision => revision + 1);
      void invalidateAnalytics();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to delete project.");
    }
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationPath) {
      return;
    }
    setError("");
    try {
      const { project } = await apiRequest<{ project: Project }>(`${organizationPath}/projects`, {
        method: "POST",
        body: jsonBody({ name: projectName })
      });
      setProjects((current) => [project, ...current]);
      setSelectedProjectId(project.id);
      setProjectName("");
      setNotice("Project created.");
      setProjectRevision(revision => revision + 1);
      void invalidateAnalytics();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create project.");
    }
  }

  async function createTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationPath || !selectedProjectId) {
      return;
    }
    setError("");
    try {
      const { task } = await apiRequest<{ task: Task }>(
        `${organizationPath}/projects/${encodeURIComponent(selectedProjectId)}/tasks`,
        {
          method: "POST",
          body: jsonBody({
            title: taskTitle,
            assigneeId: taskAssigneeId || null,
            dueAt: dateTimeIsoValue(taskDueAt)
          })
        }
      );
      if (taskQuery.page === 1 && !taskQuery.search && !taskQuery.status && !taskQuery.priority && !taskQuery.assigneeId && !taskQuery.unassigned) {
        setTasks(current => [task, ...current].slice(0, 20));
      }
      setTaskRevision(revision => revision + 1);
      setTaskTitle("");
      setTaskAssigneeId("");
      setTaskDueAt("");
      setNotice("Task created.");
      void invalidateAnalytics();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create task.");
    }
  }

  function replaceTask(projectId: string, latest: Task) {
    setTasks((current) => current.map((item) =>
      item.id === latest.id && item.version <= latest.version ? latest : item
    ));
    setOrganizationTasks((current) => current.map((item) =>
      item.id === latest.id && item.version <= latest.version ? { ...latest, projectId } : item
    ));
  }

  async function updateTaskStatus(task: Task, status: Task["status"]) {
    if (!organizationPath || !selectedProjectId) {
      return;
    }
    setError("");
    setStatusActions((current) => ({ ...current, [task.id]: "saving" }));
    let conflict = false;
    try {
      const { task: updated } = await apiRequest<{ task: Task }>(
        `${organizationPath}/projects/${encodeURIComponent(selectedProjectId)}/tasks/${encodeURIComponent(task.id)}/status`,
        { method: "PATCH", body: jsonBody({ status, version: task.version }) }
      );
      replaceTask(selectedProjectId, updated);
      setNotice("Task status updated.");
      setTaskRevision(revision => revision + 1);
      void invalidateAnalytics();
    } catch (requestError) {
      conflict = requestError instanceof ApiRequestError && requestError.status === 409;
      if (!conflict) {
        setError(requestError instanceof Error ? requestError.message : "Unable to update task.");
      }
    } finally {
      setStatusActions((current) => ({ ...current, [task.id]: conflict ? "conflict" : undefined }));
    }
  }

  async function reloadTaskStatus(taskId: string) {
    setStatusActions((current) => ({ ...current, [taskId]: "reloading" }));
    setError("");
    try {
      const { task } = await apiRequest<{ task: Task }>(
        `${organizationPath}/projects/${encodeURIComponent(selectedProjectId)}/tasks/${encodeURIComponent(taskId)}`,
        { cache: "no-store" }
      );
      replaceTask(selectedProjectId, task);
      setStatusActions((current) => ({ ...current, [taskId]: undefined }));
      setNotice("Latest task loaded. Review the current status before changing it.");
    } catch (requestError) {
      setStatusActions((current) => ({ ...current, [taskId]: "conflict" }));
      setError(requestError instanceof Error ? requestError.message : "Unable to reload task.");
    }
  }

  async function createInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationPath) {
      return;
    }
    setError("");
    setInvitationToken("");
    try {
      const result = await apiRequest<{ invitation: Invitation; invitationToken: string; emailDelivery: string }>(
        `${organizationPath}/invitations`,
        { method: "POST", body: jsonBody({ email: invitationEmail, role: invitationRole }) }
      );
      setInvitations((current) => [result.invitation, ...current]);
      setInvitationToken(result.invitationToken);
      setInvitationEmail("");
      setNotice(
        result.emailDelivery === "sent"
          ? "Invitation created and email sent."
          : `Invitation created. Email delivery: ${result.emailDelivery}.`
      );
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create invitation.");
    }
  }

  async function revokeInvitation(invitationId: string) {
    if (!organizationPath) {
      return;
    }
    try {
      await apiRequest(`${organizationPath}/invitations/${encodeURIComponent(invitationId)}`, {
        method: "DELETE"
      });
      setInvitations((current) => current.map((item) =>
        item.id === invitationId ? { ...item, status: "REVOKED" } : item
      ));
      setNotice("Invitation revoked.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to revoke invitation.");
    }
  }

  async function resendInvitation(invitationId: string) {
    if (!organizationPath) {
      return;
    }
    setError("");
    setResendingInvitationId(invitationId);
    try {
      const result = await apiRequest<{
        invitation: Invitation;
        invitationToken: string;
        emailDelivery: string;
      }>(`${organizationPath}/invitations/${encodeURIComponent(invitationId)}/resend`, {
        method: "POST"
      });
      setInvitations((current) => current.map((item) =>
        item.id === invitationId ? result.invitation : item
      ));
      setInvitationToken(result.invitationToken);
      setNotice(
        result.emailDelivery === "sent"
          ? "Invitation resent and email sent."
          : `Invitation resent. Email delivery: ${result.emailDelivery}.`
      );
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to resend invitation.");
    } finally {
      setResendingInvitationId("");
    }
  }

  async function createTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationPath) {
      return;
    }
    try {
      const { team } = await apiRequest<{ team: Team }>(`${organizationPath}/teams`, {
        method: "POST",
        body: jsonBody({ name: teamName })
      });
      setTeams((current) => [team, ...current]);
      setTeamName("");
      setNotice("Team created.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create team.");
    }
  }

  async function updateTeam(teamId: string, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationPath) {
      return;
    }
    const formData = new FormData(event.currentTarget);
    const name = formData.get("name");
    if (typeof name !== "string") {
      return;
    }
    setError("");
    try {
      const { team } = await apiRequest<{ team: Team }>(
        `${organizationPath}/teams/${encodeURIComponent(teamId)}`,
        { method: "PATCH", body: jsonBody({ name }) }
      );
      setTeams((current) => current.map((item) => item.id === team.id ? team : item));
      setNotice("Team updated.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update team.");
    }
  }

  async function deleteTeam(team: Team) {
    if (!organizationPath || !window.confirm(`Delete the team "${team.name}"?`)) {
      return;
    }
    setError("");
    try {
      await apiRequest(`${organizationPath}/teams/${encodeURIComponent(team.id)}`, {
        method: "DELETE"
      });
      setTeams((current) => current.filter((item) => item.id !== team.id));
      setNotice("Team deleted.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to delete team.");
    }
  }

  async function addTeamMember(teamId: string, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationPath) {
      return;
    }
    const formData = new FormData(event.currentTarget);
    const userId = formData.get("userId");
    const role = formData.get("role");
    if (typeof userId !== "string" || typeof role !== "string") {
      return;
    }
    setError("");
    try {
      await apiRequest(`${organizationPath}/teams/${encodeURIComponent(teamId)}/members`, {
        method: "PUT",
        body: jsonBody({ userId, role })
      });
      const { teams: updatedTeams } = await apiRequest<{ teams: Team[] }>(`${organizationPath}/teams`);
      setTeams(updatedTeams);
      setNotice("Team membership updated.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update team membership.");
    }
  }

  async function removeOrganizationMember(member: OrganizationMember) {
    if (!organizationPath || !isOwner || member.role === "ORGANIZATION_OWNER") {
      return;
    }
    if (!window.confirm(
      `Remove ${member.user.name} from this organization? Their project and team memberships will be removed, and their assigned tasks will become unassigned.`
    )) {
      return;
    }
    setError("");
    setNotice("");
    setRemovingMemberId(member.userId);
    try {
      await apiRequest(
        `${organizationPath}/members/${encodeURIComponent(member.userId)}`,
        { method: "DELETE" }
      );
      setOrganizationMembers((current) => current.filter((item) => item.userId !== member.userId));
      if (selectedProjectId) void roster.refetch();
      setTeams((current) => current.map((team) => {
        const members = team.members.filter((item) => item.userId !== member.userId);
        return { ...team, members, _count: { ...team._count, members: members.length } };
      }));
      const unassignTask = (task: Task) => task.assigneeId === member.userId
        ? { ...task, assigneeId: null, assignee: null }
        : task;
      setTasks((current) => current.map(unassignTask));
      setOrganizationTasks((current) => current.map((task) => ({
        ...unassignTask(task),
        projectId: task.projectId
      })));
      setNotice(`${member.user.name} was removed from the organization.`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to remove organization member.");
    } finally {
      setRemovingMemberId("");
    }
  }

  async function removeTeamMember(teamId: string, userId: string) {
    if (!organizationPath) {
      return;
    }
    setError("");
    try {
      await apiRequest(
        `${organizationPath}/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`,
        { method: "DELETE" }
      );
      const { teams: updatedTeams } = await apiRequest<{ teams: Team[] }>(`${organizationPath}/teams`);
      setTeams(updatedTeams);
      setNotice("Team member removed.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to remove team member.");
    }
  }

  async function toggleNotification(notification: WorkspaceNotification) {
    await apiRequest(`/notifications/${encodeURIComponent(notification.id)}/${notification.readAt ? "unread" : "read"}`, {
      method: "PATCH"
    });
    setNotifications(current => current.map(item => item.id === notification.id
      ? { ...item, readAt: notification.readAt ? null : new Date().toISOString() }
      : item
    ));
  }

  async function uploadTaskAttachment(task: Task, file: File) {
    if (!organizationPath || !selectedProjectId) {
      return;
    }
    setError("");
    try {
      const result = await apiRequest<{
        upload: { url: string };
      }>(
        `${organizationPath}/projects/${encodeURIComponent(selectedProjectId)}/tasks/${encodeURIComponent(task.id)}/attachments/metadata`,
        {
          method: "POST",
          body: jsonBody({
            originalName: file.name,
            mimeType: file.type,
            sizeBytes: file.size
          })
        }
      );
      await uploadFile(result.upload.url, file);
      setTasks((current) => current.map((item) =>
        item.id === task.id
          ? { ...item, _count: { ...item._count, attachments: item._count.attachments + 1 } }
          : item
      ));
      setNotice(`${file.name} uploaded.`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to upload attachment.");
    }
  }

  if (loading) {
    return (
      <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-8" aria-busy="true">
        <p role="status" className="text-sm font-medium text-violet-900">Loading workspace…</p>
        <div aria-hidden="true" className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map(item => <div key={item} className="owner-card h-32 bg-violet-50 motion-safe:animate-pulse" />)}
        </div>
      </main>
    );
  }

  if (session.role === "PLATFORM_ADMIN") {
    return <PlatformAdminDashboard jobStatus={jobStatus} jobError={error} onRetryJobs={() => setWorkspaceLoadRevision(current => current + 1)} />;
  }

  let analyticsState: AnalyticsState = { status: "loading" };
  if (!analyticsQuery.isFetching) {
    if (analyticsQuery.isError) {
      analyticsState = { status: "error" };
    } else if (analyticsQuery.data) {
      analyticsState = { status: "ready", summary: analyticsQuery.data.summary };
    }
  }
  const assigneeNames = new Map<string, string>([[session.userId, session.name]]);
  for (const member of [...organizationMembers, ...projectMembers, ...teams.flatMap((team) => team.members)]) {
    assigneeNames.set(member.userId, member.user.name);
  }
  for (const task of [...tasks, ...organizationTasks]) {
    if (task.assignee) {
      assigneeNames.set(task.assignee.id, task.assignee.name);
    }
  }
  const selectedProject = projects.find((project) => project.id === selectedProjectId);
  const assignedTasksWithDueDates = getAssignedTasksWithDueDates(
    organizationTasks,
    session.userId
  );

  return (
    <main id="overview" className="mx-auto max-w-7xl space-y-8 px-5 py-8 sm:px-8">
      <DashboardHeading
        eyebrow={isOwner ? `Welcome, ${session.name.trim().split(/\s+/)[0] || session.name}` : roleLabels[session.role]}
        title={session.organizationName ?? "Workspace overview"}
        description={isAuditor ? "Read-only organization activity and reporting."
          : session.role === "PROJECT_MANAGER" ? "Project delivery, task progress, and team workload."
          : session.role === "TEAM_MEMBER" ? "Your assigned work and upcoming deadlines." : undefined}
      />

      <InlineError message={error} />
      {!workspaceAvailable && <button type="button" className="owner-text-link"
        onClick={() => setWorkspaceLoadRevision(current => current + 1)}>Retry workspace</button>}
      {notice ? <p className="text-sm text-emerald-700" role="status">{notice}</p> : null}

      {settingsSelected && organizationId && (
        <OrganizationSettings key={organizationId} organizationId={organizationId}
          organizationName={session.organizationName ?? ""} />
      )}
      {workflowsSelected && <WorkflowManagement organizationPath={organizationPath} canManage canViewExecutions />}
      <div hidden={settingsSelected || workflowsSelected} className="space-y-8">
      {isOwner ? (
        <OwnerOverview organizationPath={organizationPath} projects={projects} project={selectedProject}
          taskPreview={ownerTaskPreview.isPending ? { status: "loading" }
            : ownerTaskPreview.isError ? { status: "error" }
            : { status: "ready", tasks: ownerTaskPreview.data?.tasks ?? [] }}
          analytics={analyticsState} workspaceAvailable={workspaceAvailable} onProjectSelect={setSelectedProjectId}
          revision={taskRevision + projectRevision} />
      ) : isAuditor ? (
        <AuditorOverview organizationPath={organizationPath} analytics={analyticsState}
          revision={taskRevision + projectRevision} />
      ) : session.role === "PROJECT_MANAGER" || session.role === "TEAM_MEMBER" ? (
        <WorkOverview role={session.role} userId={session.userId} projects={projects} tasks={organizationTasks}
          projectsAvailable={workspaceAvailable} onSelectProject={setSelectedProjectId}
          onRetry={() => workspaceAvailable ? setTaskRevision(revision => revision + 1) : setWorkspaceLoadRevision(revision => revision + 1)}
          state={!workspaceAvailable || organizationTasksError ? "error" : organizationTasksLoaded ? "ready" : "loading"} />
      ) : null}

      {organizationPath ? (
        <DeliveryAnalytics state={analyticsState} assigneeNames={assigneeNames}
          onRefresh={() => { void analyticsQuery.refetch(); }}
          backgroundRefresh={!isAuditor && <QueuedAnalyticsRefresh organizationPath={organizationPath} onSummary={setSummary} />} />
      ) : null}

      {canViewWorkflows && !isOwner ? (
        <WorkflowManagement
          organizationPath={organizationPath}
          canManage={isOwner}
          canViewExecutions={isOwner}
        />
      ) : null}

      <section id="projects" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ModuleHeading title="Projects" Icon={FolderKanban} description={`${projects.length} projects available to you in this organization.`} />
          {canManage ? (
            <form onSubmit={createProject} className="flex gap-2">
              <label className="sr-only" htmlFor="project-name">New project name</label>
              <input
                id="project-name"
                value={projectName}
                onChange={(event) => setProjectName(event.target.value)}
                required
                minLength={2}
                maxLength={150}
                placeholder="New project"
                className="min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
                Create
              </button>
            </form>
          ) : null}
        </div>
        <CollectionFilters name="projects" statuses={projectStatuses}
          sorts={[["recent", "Newest first"], ["name", "Name"], ["due", "Due date"]]} onApply={setProjectQuery} />
        {projectPage.isPending ? <p className="owner-empty mt-4" role="status">Loading projects…</p>
          : projectPage.isError ? <div className="owner-empty mt-4" role="alert">
            Unable to load projects. <button type="button" className="owner-text-link" onClick={() => void projectPage.refetch()}>Retry projects</button>
          </div> : projectPage.data?.projects.length ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {projectPage.data.projects.map((project) => (
              <button
                key={project.id}
                type="button"
                aria-pressed={selectedProjectId === project.id}
                onClick={() => setSelectedProjectId(project.id)}
                className={`rounded-lg border px-3 py-2 text-left text-sm ${
                  selectedProjectId === project.id
                    ? "border-indigo-300 bg-indigo-50 text-indigo-800"
                    : "border-slate-200 text-slate-700 hover:bg-slate-50"
                }`}
              >
                <span className="font-medium">{project.name}</span>
                <span className="ml-2 text-xs text-slate-600"><StatusPill status={project.status} /> · {project._count.tasks} tasks</span>
              </button>
            ))}
          </div>
        ) : <p className="owner-empty mt-4">No projects match these filters.</p>}
        <CollectionPagination name="Projects" page={projectQuery.page} hasNext={projectPage.data?.pagination?.hasNext ?? false}
          loading={projectPage.isFetching} onPage={page => setProjectQuery(current => ({ ...current, page }))} />
        {selectedProject && canManage ? (
          <div className="mt-4 border-t border-slate-100 pt-4">
            {!editingProject ? (
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => startProjectEdit(selectedProject)}
                  className="text-xs font-semibold text-indigo-700 hover:underline"
                >
                  Edit selected project
                </button>
                <button
                  type="button"
                  onClick={() => void deleteProject()}
                  className="text-xs font-semibold text-red-700 hover:underline"
                >
                  Delete project
                </button>
              </div>
            ) : (
              <form onSubmit={updateProject} className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium text-slate-700">
                  Project name
                  <input
                    value={projectEditName}
                    onChange={(event) => setProjectEditName(event.target.value)}
                    required
                    minLength={2}
                    maxLength={150}
                    className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
                  />
                </label>
                <label className="text-xs font-medium text-slate-700">
                  Status
                  <select
                    value={projectEditStatus}
                    onChange={(event) => setProjectEditStatus(event.target.value as Project["status"])}
                    className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
                  >
                    {projectStatuses.map((status) => <option key={status}>{status}</option>)}
                  </select>
                </label>
                <label className="text-xs font-medium text-slate-700">
                  Due date
                  <input
                    type="datetime-local"
                    value={projectEditDueAt}
                    onChange={(event) => setProjectEditDueAt(event.target.value)}
                    className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
                  />
                </label>
                <label className="text-xs font-medium text-slate-700">
                  Description
                  <textarea
                    value={projectEditDescription}
                    onChange={(event) => setProjectEditDescription(event.target.value)}
                    maxLength={5000}
                    rows={2}
                    className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
                  />
                </label>
                <div className="flex gap-3 sm:col-span-2">
                  <button className="rounded bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white">
                    Save project
                  </button>
                  <button type="button" onClick={() => setEditingProject(false)} className="text-xs text-slate-600 hover:underline">
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : null}
        {canManage && selectedProject && organizationPath && <div className="mt-5">
          <ProjectMembershipPanel key={projectMembersPath} path={projectMembersPath} members={projectMembers}
            canEdit={isOwner} candidates={organizationMembers} loading={roster.isPending} failed={roster.isError}
            onRefresh={async () => {
              await roster.refetch();
              setProjectRevision(revision => revision + 1);
            }} />
        </div>}
      </section>

      <div id="milestones">
      {selectedProject && organizationPath ? (
        <ProjectMilestones
          key={selectedProject.id}
          organizationPath={organizationPath}
          projectId={selectedProject.id}
          canManage={canManage}
        />
      ) : <p className="owner-empty">Select a project to view its milestones.</p>}
      </div>

      <section id="tasks" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <ModuleHeading title={selectedProject ? `Tasks · ${selectedProject.name}` : "Tasks"} Icon={ClipboardList}
          description="Browse tasks, assignments, and subtasks in the selected project." />
        {canManage && selectedProject ? (
          <form onSubmit={createTask} className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(12rem,1fr)_auto_auto_auto]">
            <label className="sr-only" htmlFor="task-title">New task title</label>
            <input
              id="task-title"
              value={taskTitle}
              onChange={(event) => setTaskTitle(event.target.value)}
              required
              minLength={2}
              maxLength={200}
              placeholder="Add a task"
              className="min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <label className="sr-only" htmlFor="task-assignee">Task assignee</label>
            <select
              id="task-assignee"
              value={taskAssigneeId}
              onChange={(event) => setTaskAssigneeId(event.target.value)}
              disabled={!membersLoaded}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:opacity-60"
            >
              <option value="">Unassigned</option>
              {projectMembers.map((member) => (
                <option key={member.userId} value={member.userId}>{member.user.name}</option>
              ))}
            </select>
            <label className="sr-only" htmlFor="task-due-date">Task due date</label>
            <input
              id="task-due-date"
              type="datetime-local"
              value={taskDueAt}
              onChange={(event) => setTaskDueAt(event.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              disabled={!membersLoaded}
              className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              Add task
            </button>
          </form>
        ) : null}
        {selectedProject && <CollectionFilters key={selectedProjectId} name="tasks" statuses={taskStatuses}
          sorts={[["due", "Due date"], ["recent", "Newest first"], ["title", "Title"], ["priority", "Highest priority"]]}
          priorities={["LOW", "MEDIUM", "HIGH", "URGENT"]} assignees={projectMembers} onApply={changeTaskQuery} />}
        <ul className="mt-4 divide-y divide-slate-100">
          {(tasksLoaded ? tasks : []).map((task) => (
            <li key={task.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium">{task.title}</p>
                {task.parentId && <p className="text-xs font-medium text-violet-800">
                  {tasks.some(parent => parent.id === task.parentId)
                    ? `Subtask of ${tasks.find(parent => parent.id === task.parentId)?.title}` : "Subtask"}
                </p>}
                <p className="mt-1 text-xs text-slate-500">
                  {task.priority} · {task.assignee?.name ?? "Unassigned"} · {dateLabel(task.dueAt)} · {task._count.attachments} files
                </p>
              </div>
              <button type="button" aria-label={`Open details for ${task.title}`} className="owner-text-link"
                onClick={event => {
                  detailTrigger.current = event.currentTarget;
                  setDetailSelection({ projectId: selectedProjectId, taskId: task.id });
                }}>Task details{task._count.subtasks > 0 && ` · ${task._count.subtasks} subtasks`}</button>
              {(!isAuditor && (session.role !== "TEAM_MEMBER" || task.assigneeId === session.userId)) ? (
                <label className="sr-only" htmlFor={`task-status-${task.id}`}>Update status for {task.title}</label>
              ) : null}
              {(!isAuditor && (session.role !== "TEAM_MEMBER" || task.assigneeId === session.userId)) ? (
                <select
                  id={`task-status-${task.id}`}
                  value={task.status}
                  disabled={Boolean(statusActions[task.id])}
                  onChange={(event) => void updateTaskStatus(task, event.target.value as Task["status"])}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                >
                  {taskStatuses.map((status) => <option key={status}>{status}</option>)}
                </select>
              ) : <StatusPill status={task.status} />}
              {statusActions[task.id] === "conflict" || statusActions[task.id] === "reloading" ? (
                <div className="text-xs text-red-700" role="alert">
                  This task changed since you loaded it.{" "}
                  <button type="button" disabled={statusActions[task.id] === "reloading"}
                    onClick={() => void reloadTaskStatus(task.id)}
                    className="font-semibold underline">
                    Reload current status
                  </button>
                </div>
              ) : null}
              {!isAuditor && <label className="cursor-pointer rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                Upload file
                <input
                  type="file"
                  className="sr-only"
                  accept="application/pdf,image/png,image/jpeg,image/webp,text/plain"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) {
                      void uploadTaskAttachment(task, file);
                      event.currentTarget.value = "";
                    }
                  }}
                />
              </label>}
              {organizationPath ? (
                <>
                  <TaskAttachments
                    organizationPath={organizationPath}
                    projectId={selectedProjectId}
                    taskId={task.id}
                  />
                  <TaskComments
                    readOnly={isAuditor}
                    organizationPath={organizationPath}
                    projectId={selectedProjectId}
                    taskId={task.id}
                  />
                </>
              ) : null}
              {canManage && organizationPath ? (
                <TaskEditor
                  organizationPath={organizationPath}
                  projectId={selectedProjectId}
                  task={task}
                  projectMembers={projectMembers}
                  membersLoaded={membersLoaded}
                  onUpdated={(updated) => {
                    replaceTask(selectedProjectId, updated);
                    setNotice("Task updated.");
                    setTaskRevision(revision => revision + 1);
                    void invalidateAnalytics();
                  }}
                  onReloaded={(latest) => replaceTask(selectedProjectId, latest)}
                  onDeleted={(taskId) => {
                    setTasks((current) => current.filter((item) => item.id !== taskId));
                    setNotice("Task deleted.");
                    setTaskRevision(revision => revision + 1);
                    void invalidateAnalytics();
                  }}
                />
              ) : null}
            </li>
          ))}
          {!selectedProjectId ? <li className="owner-empty">Select a project to see its tasks.</li>
            : !tasksLoaded ? <li role="status" className="owner-empty">Loading project tasks…</li>
            : taskErrorProjectId === selectedProjectId ? <li role="alert" className="owner-empty">
              Unable to load tasks. <button type="button" className="owner-text-link" onClick={() => setTaskRevision(revision => revision + 1)}>Retry tasks</button>
            </li> : !tasks.length ? <li className="owner-empty">No tasks match these filters.</li> : null}
        </ul>
        {selectedProject && <CollectionPagination name="Tasks" page={taskQuery.page} hasNext={tasksLoaded && hasMoreTasks}
          loading={!tasksLoaded} onPage={page => changeTaskQuery({ ...taskQuery, page })} />}
      </section>

      {detailSelection && detailSelection.projectId === selectedProjectId && organizationPath &&
        <TaskDetails key={`${selectedProjectId}:${detailSelection.taskId}`} collectionPath={projectTasksPath}
          initialId={detailSelection.taskId} canManage={canManage}
          memberId={session.role === "TEAM_MEMBER" ? session.userId : undefined}
          projectMembers={projectMembers} membersLoaded={membersLoaded} revision={taskRevision}
          onClose={closeTaskDetails} onChanged={refreshTaskDetails}
          renderEditor={task => <TaskEditor organizationPath={organizationPath} projectId={selectedProjectId}
            task={task} projectMembers={projectMembers} membersLoaded={membersLoaded}
            possibleParents={tasksProjectId === selectedProjectId ? tasks : []}
            onUpdated={updated => { replaceTask(selectedProjectId, updated); refreshTaskDetails(); }}
            onReloaded={latest => replaceTask(selectedProjectId, latest)}
            onDeleted={() => { closeTaskDetails(); refreshTaskDetails(); }} />} />}

      {session.role === "TEAM_MEMBER" ? (
        <section id="calendar" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <ModuleHeading title="My task due dates" Icon={CalendarDays} description="Review your assigned deadlines or export them to your calendar." />
          <p className="mt-1 text-sm text-slate-500">Assigned tasks across your projects, ordered by due date.</p>
          {organizationTasksLoaded && !organizationTasksLoading && assignedTasksWithDueDates.length > 0 ? (
            <button type="button" className="mt-3 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium"
              onClick={() => {
                const calendar = buildTaskCalendar(assignedTasksWithDueDates, session.userId);
                const url = URL.createObjectURL(new Blob([calendar], { type: "text/calendar;charset=utf-8" }));
                const link = document.createElement("a");
                link.href = url;
                link.download = "worksphere-task-deadlines.ics";
                link.click();
                window.setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}>
              Download calendar (.ics)
            </button>
          ) : null}
          {organizationTasksLoading ? (
            <p className="mt-3 text-sm text-slate-500" role="status">Loading due dates…</p>
          ) : organizationTasksError || !workspaceAvailable ? (
            <p className="mt-3 text-sm text-red-700" role="alert">Unable to load due dates. See the dashboard error above.</p>
          ) : assignedTasksWithDueDates.length ? (
            <ul className="mt-3 divide-y divide-slate-100">
              {assignedTasksWithDueDates.map((task) => (
                <li key={task.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <span className="text-sm font-medium">
                    {task.title}
                    <span className="ml-2 text-xs font-normal text-slate-500">
                      {projects.find((project) => project.id === task.projectId)?.name ?? "Project"}
                    </span>
                  </span>
                  <span className="text-xs text-slate-500">
                    {dateLabel(task.dueAt)} · {task.status.replaceAll("_", " ")}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-slate-500">
              No assigned tasks with due dates across your projects.
            </p>
          )}
        </section>
      ) : null}

      {session.role === "PROJECT_MANAGER" ? (
        <section id="team" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <ModuleHeading title="Team progress" Icon={Users} description="Review the teams and assignments in this workspace." />
          <p className="mt-1 text-sm text-slate-500">Assigned task completion by team member across visible projects.</p>
          {organizationTasksLoading ? (
            <p className="mt-3 text-sm text-slate-500" role="status">Loading team progress…</p>
          ) : !organizationTasksLoaded ? (
            <p className="mt-3 text-sm text-red-700" role="alert">Team progress could not be loaded.</p>
          ) : teams.length ? (
            <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {teams.map((team) => (
                <li key={team.id} className="rounded-lg border border-slate-200 p-4">
                  <h3 className="text-sm font-semibold">{team.name}</h3>
                  {team.members.length ? (
                    <ul className="mt-3 space-y-3">
                      {team.members.map((member) => {
                        const memberTasks = organizationTasks.filter((task) => task.assigneeId === member.userId);
                        const completedTasks = memberTasks.filter((task) => task.status === "DONE").length;
                        const completion = memberTasks.length
                          ? Math.round((completedTasks / memberTasks.length) * 100)
                          : 0;
                        return (
                          <li key={member.userId}>
                            <div className="flex justify-between gap-2 text-xs">
                              <span>{member.user.name}</span>
                              <span className="text-slate-500">{completedTasks}/{memberTasks.length} done</span>
                            </div>
                            <progress
                              className="mt-1 h-2 w-full accent-violet-600"
                              value={completion}
                              max={100}
                              aria-label={`${member.user.name}: ${completion}% of assigned tasks complete`}
                            />
                          </li>
                        );
                      })}
                    </ul>
                  ) : <p className="mt-3 text-xs text-slate-500">No team members.</p>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-slate-500">No teams have been created in this organization.</p>
          )}
        </section>
      ) : null}

      {isOwner ? (
        <section id="invitations" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <ModuleHeading title="Invitations" Icon={Mail} description="Invite people and manage pending invitations." />
          <form onSubmit={createInvitation} className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
            <label className="sr-only" htmlFor="invite-email">Invite email address</label>
            <input
              id="invite-email"
              type="email"
              value={invitationEmail}
              onChange={(event) => setInvitationEmail(event.target.value)}
              required
              placeholder="teammate@example.com"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <label className="sr-only" htmlFor="invite-role">Invitation role</label>
            <select
              id="invite-role"
              value={invitationRole}
              onChange={(event) => setInvitationRole(event.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="PROJECT_MANAGER">Project manager</option>
              <option value="TEAM_MEMBER">Team member</option>
              <option value="AUDITOR">Auditor</option>
            </select>
            <button className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
              Send invitation
            </button>
          </form>
          {invitationToken ? (
            <p className="mt-3 break-all rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
              One-time invite token (copy it now): <strong>{invitationToken}</strong>
            </p>
          ) : null}
          <ul className="mt-4 divide-y divide-slate-100">
            {invitations.map((invitation) => (
              <li key={invitation.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <span>{invitation.email} · {invitation.role} · {invitation.status}</span>
                {invitation.status === "PENDING" ? (
                  <span className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void resendInvitation(invitation.id)}
                      disabled={Boolean(resendingInvitationId)}
                      className="text-xs font-semibold text-indigo-700 hover:underline disabled:opacity-50"
                    >
                      {resendingInvitationId === invitation.id ? "Resending…" : "Resend"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void revokeInvitation(invitation.id)}
                      disabled={resendingInvitationId === invitation.id}
                      className="text-xs font-semibold text-red-700 hover:underline disabled:opacity-50"
                    >
                      Revoke
                    </button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {isOwner ? (
        <section id="members" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <ModuleHeading title="Organization members" Icon={Users} description="Review access to this organization." />
          <p className="mt-1 text-sm text-slate-500">
            Removing a member revokes their organization, project, and team access and unassigns their tasks. Organization owners are protected.
          </p>
          <ul className="mt-4 divide-y divide-slate-100">
            {organizationMembers.map((member) => (
              <li key={member.userId} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="text-sm">
                  <p className="font-medium">{member.user.name}</p>
                  <p className="text-xs text-slate-500">
                    {member.user.email} · {member.role.replaceAll("_", " ").toLowerCase()}
                  </p>
                </div>
                {member.role === "ORGANIZATION_OWNER" ? (
                  <span className="text-xs text-slate-500">Owner protected</span>
                ) : (
                  <button
                    type="button"
                    disabled={removingMemberId === member.userId}
                    onClick={() => void removeOrganizationMember(member)}
                    className="text-xs font-semibold text-red-700 hover:underline disabled:opacity-50"
                    aria-label={`Remove ${member.user.name} from organization`}
                  >
                    {removingMemberId === member.userId ? "Removing…" : "Remove from organization"}
                  </button>
                )}
              </li>
            ))}
            {!organizationMembers.length ? (
              <li className="py-3 text-sm text-slate-500">No organization members found.</li>
            ) : null}
          </ul>
        </section>
      ) : null}

      {isOwner ? (
        <section id="team" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <ModuleHeading title="Teams" Icon={Users} description="Group organization members into project teams." />
              <p className="mt-1 text-sm text-slate-500">Organization teams and member counts.</p>
            </div>
            <form onSubmit={createTeam} className="flex gap-2">
              <label className="sr-only" htmlFor="team-name">New team name</label>
              <input
                id="team-name"
                value={teamName}
                onChange={(event) => setTeamName(event.target.value)}
                required
                minLength={2}
                maxLength={100}
                placeholder="New team"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold hover:bg-slate-50">
                Create team
              </button>
            </form>
          </div>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {teams.map((team) => (
              <li key={team.id} className="rounded-lg border border-slate-200 p-4 text-sm">
                <form onSubmit={(event) => void updateTeam(team.id, event)} className="flex flex-wrap gap-2">
                  <label className="sr-only" htmlFor={`team-name-${team.id}`}>Name for {team.name}</label>
                  <input
                    id={`team-name-${team.id}`}
                    name="name"
                    defaultValue={team.name}
                    required
                    minLength={2}
                    maxLength={100}
                    className="min-w-0 flex-1 rounded border border-slate-200 px-2 py-1 font-semibold"
                  />
                  <button className="rounded border border-slate-200 px-2 py-1 text-xs">Save</button>
                  <button
                    type="button"
                    onClick={() => void deleteTeam(team)}
                    className="rounded border border-red-200 px-2 py-1 text-xs text-red-700"
                  >
                    Delete
                  </button>
                </form>
                <p className="mt-1 text-xs text-slate-500">{team._count.members} members</p>
                <ul className="mt-3 space-y-2">
                  {team.members.map((member) => (
                    <li key={member.userId} className="flex items-center justify-between gap-2 text-xs">
                      <span>{member.user.name} · {member.role.toLowerCase()}</span>
                      <button
                        type="button"
                        onClick={() => void removeTeamMember(team.id, member.userId)}
                        className="text-red-700 hover:underline"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
                <form onSubmit={(event) => void addTeamMember(team.id, event)} className="mt-3 flex flex-wrap gap-2">
                  <label className="sr-only" htmlFor={`team-member-${team.id}`}>Organization member</label>
                  <select
                    id={`team-member-${team.id}`}
                    name="userId"
                    required
                    defaultValue=""
                    className="min-w-0 flex-1 rounded border border-slate-200 px-2 py-1 text-xs"
                  >
                    <option value="" disabled>Select member</option>
                    {organizationMembers.map((member) => (
                      <option key={member.userId} value={member.userId}>
                        {member.user.name} ({member.role.replaceAll("_", " ").toLowerCase()})
                      </option>
                    ))}
                  </select>
                  <label className="sr-only" htmlFor={`team-role-${team.id}`}>Team role</label>
                  <select
                    id={`team-role-${team.id}`}
                    name="role"
                    className="rounded border border-slate-200 px-2 py-1 text-xs"
                  >
                    <option value="MEMBER">Member</option>
                    <option value="LEAD">Lead</option>
                  </select>
                  <button
                    disabled={!organizationMembers.length}
                    className="rounded border border-slate-200 px-2 py-1 text-xs disabled:opacity-50"
                  >
                    Add
                  </button>
                </form>
              </li>
            ))}
            {!teams.length ? <li className="text-sm text-slate-500">No teams created yet.</li> : null}
          </ul>
        </section>
      ) : null}

      <WorkspaceNotifications notifications={notifications} available={workspaceAvailable} readOnly={isAuditor}
        onRetry={() => setWorkspaceLoadRevision(revision => revision + 1)} onToggle={toggleNotification} />

      {canViewAudit ? (
        <AuditActivityPanel organizationPath={organizationPath} />
      ) : null}
      </div>
    </main>
  );
}
