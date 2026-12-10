"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  apiRequest,
  getApiUrl,
  jsonBody,
  uploadFile
} from "@/lib/api";
import type { DashboardSession } from "@/lib/auth";
import { getAssignedTasksWithDueDates } from "@/lib/task-calendar";
import { OrganizationSettings } from "@/components/OrganizationSettings";
import { WorkflowManagement } from "@/components/WorkflowManagement";
import { AuditActivityPanel } from "@/components/AuditActivityPanel";
import { PlatformAdminDashboard } from "@/components/PlatformAdminDashboard";

type Project = {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  status: "PLANNING" | "ACTIVE" | "ON_HOLD" | "COMPLETED" | "ARCHIVED";
  dueAt: string | null;
  _count: { tasks: number; milestones: number; members: number };
};

type Task = {
  id: string;
  title: string;
  description: string | null;
  status: "TODO" | "IN_PROGRESS" | "IN_REVIEW" | "DONE" | "BLOCKED";
  priority: string;
  dueAt: string | null;
  assigneeId: string | null;
  assignee: { id: string; name: string; email: string } | null;
  _count: { subtasks: number; comments: number; attachments: number };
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

type Notification = {
  id: string;
  type: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
};

type AnalyticsSummary = {
  project_count: number;
  active_project_count: number;
  task_count: number;
  completed_task_count: number;
  overdue_task_count: number;
  task_completion_rate: number;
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
type ProjectMember = {
  userId: string;
  role: "PROJECT_MANAGER" | "MEMBER";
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
            <a
              href={getApiUrl(
                `${organizationPath}/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/attachments/${encodeURIComponent(attachment.id)}/content`
              )}
              className="text-xs text-indigo-700 underline"
            >
              {attachment.originalName} ({Math.ceil(attachment.sizeBytes / 1024)} KB)
            </a>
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
  taskId
}: {
  organizationPath: string;
  projectId: string;
  taskId: string;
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
      <form onSubmit={addComment} className="mt-2 flex gap-2">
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
      </form>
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

  useEffect(() => {
    let active = true;
    apiRequest<{ milestones: Milestone[] }>(
      `${organizationPath}/projects/${encodeURIComponent(projectId)}/milestones`
    )
      .then(({ milestones: items }) => {
        if (active) {
          setMilestones(items);
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(requestError instanceof Error ? requestError.message : "Unable to load milestones.");
        }
      });
    return () => {
      active = false;
    };
  }, [organizationPath, projectId]);

  async function createMilestone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
    }
  }

  async function updateMilestone(milestone: Milestone, status: Milestone["status"]) {
    setError("");
    try {
      const { milestone: updated } = await apiRequest<{ milestone: Milestone }>(
        `${organizationPath}/projects/${encodeURIComponent(projectId)}/milestones/${encodeURIComponent(milestone.id)}`,
        { method: "PATCH", body: jsonBody({ status }) }
      );
      setMilestones((current) => current.map((item) => item.id === updated.id ? updated : item));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update milestone.");
    }
  }

  async function deleteMilestone(milestone: Milestone) {
    if (!window.confirm(`Delete the milestone "${milestone.title}"?`)) {
      return;
    }
    setError("");
    try {
      await apiRequest(
        `${organizationPath}/projects/${encodeURIComponent(projectId)}/milestones/${encodeURIComponent(milestone.id)}`,
        { method: "DELETE" }
      );
      setMilestones((current) => current.filter((item) => item.id !== milestone.id));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to delete milestone.");
    }
  }

  return (
    <section className="mt-4 rounded-lg border border-slate-200 p-4">
      <h3 className="text-sm font-semibold">Milestones</h3>
      <InlineError message={error} />
      {canManage ? (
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
          <button className="rounded-lg border border-slate-300 px-3 py-2 text-sm">Add</button>
        </form>
      ) : null}
      <ul className="mt-3 divide-y divide-slate-100">
        {milestones.map((milestone) => (
          <li key={milestone.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
            <span>{milestone.title}{milestone.dueAt ? ` · ${dateLabel(milestone.dueAt)}` : ""}</span>
            {canManage ? (
              <div className="flex items-center gap-2">
                <label className="sr-only" htmlFor={`milestone-status-${milestone.id}`}>Status for {milestone.title}</label>
                <select
                  id={`milestone-status-${milestone.id}`}
                  value={milestone.status}
                  onChange={(event) => void updateMilestone(milestone, event.target.value as Milestone["status"])}
                  className="rounded border border-slate-200 px-2 py-1 text-xs"
                >
                  {["PLANNED", "IN_PROGRESS", "COMPLETED", "BLOCKED"].map((status) => (
                    <option key={status}>{status}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void deleteMilestone(milestone)}
                  className="text-xs font-medium text-red-700 hover:underline"
                  aria-label={`Delete milestone ${milestone.title}`}
                >
                  Delete
                </button>
              </div>
            ) : <span className="text-xs text-slate-500">{milestone.status}</span>}
          </li>
        ))}
        {!milestones.length ? <li className="py-2 text-xs text-slate-500">No milestones yet.</li> : null}
      </ul>
    </section>
  );
}

function TaskEditor({
  organizationPath,
  projectId,
  task,
  projectMembers,
  membersLoaded,
  onUpdated,
  onDeleted
}: {
  organizationPath: string;
  projectId: string;
  task: Task;
  projectMembers: ProjectMember[];
  membersLoaded: boolean;
  onUpdated: (task: Task) => void;
  onDeleted: (taskId: string) => void;
}) {
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description ?? "");
  const [priority, setPriority] = useState(task.priority);
  const [assigneeId, setAssigneeId] = useState(task.assigneeId ?? "");
  const [dueAt, setDueAt] = useState(dateTimeInputValue(task.dueAt));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function saveTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const { task: updated } = await apiRequest<{ task: Task }>(
        `${organizationPath}/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(task.id)}`,
        {
          method: "PATCH",
          body: jsonBody({
            title: title.trim(),
            description: description.trim() || null,
            priority,
            assigneeId: assigneeId || null,
            dueAt: dateTimeIsoValue(dueAt)
          })
        }
      );
      onUpdated(updated);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update task.");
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
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            required
            minLength={2}
            maxLength={200}
            className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          />
        </label>
        <label className="text-xs font-medium text-slate-700">
          Priority
          <select
            value={priority}
            onChange={(event) => setPriority(event.target.value)}
            className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          >
            {["LOW", "MEDIUM", "HIGH", "URGENT"].map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-slate-700">
          Assignee
          <select
            value={assigneeId}
            onChange={(event) => setAssigneeId(event.target.value)}
            disabled={!membersLoaded}
            className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm disabled:opacity-60"
          >
            <option value="">Unassigned</option>
            {projectMembers.map((member) => (
              <option key={member.userId} value={member.userId}>{member.user.name} · {member.role.replaceAll("_", " ").toLowerCase()}</option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-slate-700">
          Due date
          <input
            type="datetime-local"
            value={dueAt}
            onChange={(event) => setDueAt(event.target.value)}
            className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          />
        </label>
        <label className="text-xs font-medium text-slate-700 sm:col-span-2">
          Description
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={10000}
            rows={2}
            className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          />
        </label>
        {!membersLoaded ? <p className="text-xs text-slate-500" role="status">Loading project members…</p> : null}
        {error ? <p className="text-xs text-red-700 sm:col-span-2" role="alert">{error}</p> : null}
        <div className="flex gap-3 sm:col-span-2">
          <button
            disabled={saving || !membersLoaded}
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

export function WorkspaceDashboard({ session }: { session: DashboardSession }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [tasksProjectId, setTasksProjectId] = useState("");
  const [organizationTasks, setOrganizationTasks] = useState<OrganizationTask[]>([]);
  const [organizationTasksLoaded, setOrganizationTasksLoaded] = useState(false);
  const [organizationTasksLoading, setOrganizationTasksLoading] = useState(false);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [organizationMembers, setOrganizationMembers] = useState<OrganizationMember[]>([]);
  const [projectMembers, setProjectMembers] = useState<ProjectMember[]>([]);
  const [projectMembersProjectId, setProjectMembersProjectId] = useState("");
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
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
  const [loading, setLoading] = useState(true);
  const [removingMemberId, setRemovingMemberId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const organizationId = session.organizationId;
  const organizationPath = organizationId
    ? `/organizations/${encodeURIComponent(organizationId)}`
    : "";
  const canManage = session.role === "ORGANIZATION_OWNER" || session.role === "PROJECT_MANAGER";
  const isOwner = session.role === "ORGANIZATION_OWNER";
  const canViewWorkflows = isOwner || session.role === "PROJECT_MANAGER";
  const canViewAudit = isOwner || session.role === "AUDITOR";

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
          analyticsResult,
          teamResult,
          memberResult,
          invitationResult
        ] = await Promise.all([
          apiRequest<{ projects: Project[] }>(`${organizationPath}/projects`),
          apiRequest<{ notifications: Notification[] }>(
            `/notifications?organizationId=${encodeURIComponent(organizationId)}&pageSize=50`
          ),
          apiRequest<{ summary: AnalyticsSummary }>(`${organizationPath}/analytics/summary`),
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
          setAnalytics(analyticsResult.summary);
          setTeams(teamResult.teams);
          setOrganizationMembers(memberResult.members);
          setInvitations(invitationResult.invitations);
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
  }, [organizationId, organizationPath, session.role, isOwner, canViewAudit, canViewWorkflows]);

  useEffect(() => {
    if (!organizationPath || (session.role !== "TEAM_MEMBER" && session.role !== "PROJECT_MANAGER")) {
      return;
    }
    let active = true;
    async function loadOrganizationTasks() {
      if (!projects.length) {
        setOrganizationTasks([]);
        setOrganizationTasksLoaded(true);
        setOrganizationTasksLoading(false);
        return;
      }
      setOrganizationTasksLoading(true);
      setOrganizationTasksLoaded(false);
      setError("");
      try {
        const tasksByProject = await Promise.all(projects.map(async (project) => {
          const projectTasks: OrganizationTask[] = [];
          let page = 1;
          while (true) {
            const result = await apiRequest<{ tasks: Task[] }>(
              `${organizationPath}/projects/${encodeURIComponent(project.id)}/tasks?page=${page}&pageSize=100`
            );
            projectTasks.push(...result.tasks.map((task) => ({ ...task, projectId: project.id })));
            if (result.tasks.length < 100) {
              return projectTasks;
            }
            page += 1;
          }
        }));
        if (active) {
          setOrganizationTasks(tasksByProject.flat());
          setOrganizationTasksLoaded(true);
        }
      } catch (requestError) {
        if (active) {
          setError(requestError instanceof Error ? requestError.message : "Unable to load organization task progress.");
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
    };
  }, [organizationPath, projects, session.role]);

  useEffect(() => {
    if (!organizationPath || !selectedProjectId) {
      return;
    }
    let active = true;
    apiRequest<{ tasks: Task[] }>(
      `${organizationPath}/projects/${encodeURIComponent(selectedProjectId)}/tasks?pageSize=100`
    )
      .then(({ tasks: projectTasks }) => {
        if (active) {
          setTasks(projectTasks);
          setTasksProjectId(selectedProjectId);
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setTasks([]);
          setTasksProjectId(selectedProjectId);
          setError(requestError instanceof Error ? requestError.message : "Unable to load tasks.");
        }
      });
    return () => {
      active = false;
    };
  }, [organizationPath, selectedProjectId]);

  useEffect(() => {
    if (!organizationPath || !selectedProjectId || !canManage) {
      return;
    }
    let active = true;
    apiRequest<{ members: ProjectMember[] }>(
      `${organizationPath}/projects/${encodeURIComponent(selectedProjectId)}/members`
    )
      .then(({ members }) => {
        if (active) {
          setProjectMembers(members);
          setProjectMembersProjectId(selectedProjectId);
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setProjectMembers([]);
          setProjectMembersProjectId(selectedProjectId);
          setError(requestError instanceof Error ? requestError.message : "Unable to load project members.");
        }
      });
    return () => {
      active = false;
    };
  }, [organizationPath, selectedProjectId, canManage]);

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
      setTasks((current) => [task, ...current]);
      setTaskTitle("");
      setTaskAssigneeId("");
      setTaskDueAt("");
      setNotice("Task created.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create task.");
    }
  }

  async function updateTaskStatus(task: Task, status: Task["status"]) {
    if (!organizationPath || !selectedProjectId) {
      return;
    }
    setError("");
    try {
      await apiRequest(
        `${organizationPath}/projects/${encodeURIComponent(selectedProjectId)}/tasks/${encodeURIComponent(task.id)}/status`,
        { method: "PATCH", body: jsonBody({ status }) }
      );
      setTasks((current) => current.map((item) => item.id === task.id ? { ...item, status } : item));
      setNotice("Task status updated.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update task.");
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
      setProjectMembers((current) => current.filter((item) => item.userId !== member.userId));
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

  async function toggleNotification(notification: Notification) {
    try {
      await apiRequest(`/notifications/${encodeURIComponent(notification.id)}/${notification.readAt ? "unread" : "read"}`, {
        method: "PATCH"
      });
      setNotifications((current) => current.map((item) =>
        item.id === notification.id
          ? { ...item, readAt: item.readAt ? null : new Date().toISOString() }
          : item
      ));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update notification.");
    }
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
    return <main className="mx-auto max-w-7xl px-5 py-10" role="status">Loading workspace…</main>;
  }

  if (session.role === "PLATFORM_ADMIN") {
    return <PlatformAdminDashboard jobStatus={jobStatus} jobError={error} />;
  }

  const unreadCount = notifications.filter((notification) => !notification.readAt).length;
  const selectedProject = projects.find((project) => project.id === selectedProjectId);
  const assignedTasksWithDueDates = getAssignedTasksWithDueDates(
    organizationTasks,
    session.userId
  );

  return (
    <main id="overview" className="mx-auto max-w-7xl space-y-8 px-5 py-8 sm:px-8">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm font-medium text-indigo-700">{session.role.replaceAll("_", " ")}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
            {session.organizationName ?? "Workspace overview"}
          </h1>
          <p className="mt-2 text-sm text-slate-500">Projects, tasks, team, and activity from your organization.</p>
        </div>
      </header>

      <InlineError message={error} />
      {notice ? <p className="text-sm text-emerald-700" role="status">{notice}</p> : null}

      <section aria-label="Organization summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Projects", analytics?.project_count ?? projects.length],
          ["Tasks", analytics?.task_count ?? "—"],
          ["Completed", analytics?.completed_task_count ?? "—"],
          ["Unread notifications", unreadCount]
        ].map(([label, value]) => (
          <article key={label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm font-medium text-slate-500">{label}</p>
            <p className="mt-3 text-3xl font-bold">{value}</p>
          </article>
        ))}
      </section>

      {analytics ? (
        <section id="reports" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold">Delivery analytics</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <p className="text-sm text-slate-600">Active projects: <strong>{analytics.active_project_count}</strong></p>
            <p className="text-sm text-slate-600">Overdue tasks: <strong>{analytics.overdue_task_count}</strong></p>
            <p className="text-sm text-slate-600">Completion: <strong>{analytics.task_completion_rate}%</strong></p>
          </div>
        </section>
      ) : null}

      {isOwner && organizationId ? (
        <OrganizationSettings
          key={organizationId}
          organizationId={organizationId}
          organizationName={session.organizationName ?? ""}
        />
      ) : null}

      {canViewWorkflows ? (
        <WorkflowManagement
          organizationPath={organizationPath}
          canManage={isOwner}
          canViewExecutions={isOwner}
        />
      ) : null}

      <section id="projects" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Projects</h2>
            <p className="mt-1 text-sm text-slate-500">{projects.length} projects available in this organization.</p>
          </div>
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
        {projects.length ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {projects.map((project) => (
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
                <span className="ml-2 text-xs text-slate-500">{project.status} · {project._count.tasks} tasks</span>
              </button>
            ))}
          </div>
        ) : <p className="mt-4 text-sm text-slate-500">No projects yet.</p>}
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
      </section>

      {selectedProject && organizationPath ? (
        <ProjectMilestones
          key={selectedProject.id}
          organizationPath={organizationPath}
          projectId={selectedProject.id}
          canManage={canManage}
        />
      ) : null}

      <section id="tasks" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h2 className="font-semibold">Tasks {selectedProject ? `· ${selectedProject.name}` : ""}</h2>
          <p className="mt-1 text-sm text-slate-500">Status and assignments are enforced by the API.</p>
        </div>
        {canManage && selectedProject ? (
          <form onSubmit={createTask} className="mt-4 grid gap-2 sm:grid-cols-[minmax(12rem,1fr)_auto_auto_auto]">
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
              disabled={projectMembersProjectId !== selectedProjectId}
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
              disabled={projectMembersProjectId !== selectedProjectId}
              className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              Add task
            </button>
          </form>
        ) : null}
        <ul className="mt-4 divide-y divide-slate-100">
          {(tasksProjectId === selectedProjectId ? tasks : []).map((task) => (
            <li key={task.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{task.title}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {task.priority} · {task.assignee?.name ?? "Unassigned"} · {dateLabel(task.dueAt)} · {task._count.attachments} files
                </p>
              </div>
              {(session.role !== "TEAM_MEMBER" || task.assigneeId === session.userId) ? (
                <label className="sr-only" htmlFor={`task-status-${task.id}`}>Update status for {task.title}</label>
              ) : null}
              {(session.role !== "TEAM_MEMBER" || task.assigneeId === session.userId) ? (
                <select
                  id={`task-status-${task.id}`}
                  value={task.status}
                  onChange={(event) => void updateTaskStatus(task, event.target.value as Task["status"])}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                >
                  {taskStatuses.map((status) => <option key={status}>{status}</option>)}
                </select>
              ) : <span className="text-xs text-slate-500">{task.status}</span>}
              <label className="cursor-pointer rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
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
              </label>
              {organizationPath ? (
                <>
                  <TaskAttachments
                    organizationPath={organizationPath}
                    projectId={selectedProjectId}
                    taskId={task.id}
                  />
                  <TaskComments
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
                  membersLoaded={projectMembersProjectId === selectedProjectId}
                  onUpdated={(updated) => {
                    setTasks((current) => current.map((item) => item.id === updated.id ? updated : item));
                    setNotice("Task updated.");
                  }}
                  onDeleted={(taskId) => {
                    setTasks((current) => current.filter((item) => item.id !== taskId));
                    setNotice("Task deleted.");
                  }}
                />
              ) : null}
            </li>
          ))}
          {tasksProjectId !== selectedProjectId || !tasks.length ? (
            <li className="py-4 text-sm text-slate-500">
              {!selectedProjectId
                ? "Select a project to see its tasks."
                : tasksProjectId !== selectedProjectId
                  ? "Loading project tasks…"
                  : "No tasks in this project yet."}
            </li>
          ) : null}
        </ul>
      </section>

      {session.role === "TEAM_MEMBER" ? (
        <section id="calendar" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold">My task due dates</h2>
          <p className="mt-1 text-sm text-slate-500">Assigned tasks across your projects, ordered by due date.</p>
          {organizationTasksLoading ? (
            <p className="mt-3 text-sm text-slate-500" role="status">Loading due dates…</p>
          ) : error && !organizationTasksLoaded ? (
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
          <h2 className="font-semibold">Team progress</h2>
          <p className="mt-1 text-sm text-slate-500">Assigned task completion by team member across this organization.</p>
          {organizationTasksLoading ? (
            <p className="mt-3 text-sm text-slate-500" role="status">Loading team progress…</p>
          ) : !organizationTasksLoaded ? (
            <p className="mt-3 text-sm text-red-700" role="alert">Team progress could not be loaded. See the dashboard error above.</p>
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
                              className="mt-1 h-2 w-full accent-indigo-600"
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
          <h2 className="font-semibold">Invitations</h2>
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
                  <button
                    type="button"
                    onClick={() => void revokeInvitation(invitation.id)}
                    className="text-xs font-semibold text-red-700 hover:underline"
                  >
                    Revoke
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {isOwner ? (
        <section id="members" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold">Organization members</h2>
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
              <h2 className="font-semibold">Teams</h2>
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

      <section id="notifications" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold">Notifications</h2>
        <ul className="mt-3 divide-y divide-slate-100">
          {notifications.map((notification) => (
            <li key={notification.id} className="flex items-start justify-between gap-3 py-3">
              <div>
                <p className="text-sm font-medium">{notification.title}</p>
                <p className="mt-1 text-sm text-slate-600">{notification.body}</p>
                <p className="mt-1 text-xs text-slate-400">{dateLabel(notification.createdAt)}</p>
              </div>
              <button
                type="button"
                onClick={() => void toggleNotification(notification)}
                className="shrink-0 text-xs font-semibold text-indigo-700 hover:underline"
              >
                Mark {notification.readAt ? "unread" : "read"}
              </button>
            </li>
          ))}
          {!notifications.length ? <li className="py-3 text-sm text-slate-500">No notifications.</li> : null}
        </ul>
      </section>

      {canViewAudit ? (
        <AuditActivityPanel organizationPath={organizationPath} />
      ) : null}
    </main>
  );
}
