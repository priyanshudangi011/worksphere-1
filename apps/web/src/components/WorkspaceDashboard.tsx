"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  apiRequest,
  getApiUrl,
  jsonBody,
  uploadFile
} from "@/lib/api";
import type { DashboardSession } from "@/lib/auth";

type Project = {
  id: string;
  name: string;
  description: string | null;
  status: string;
  dueAt: string | null;
  _count: { tasks: number; milestones: number; members: number };
};

type Task = {
  id: string;
  title: string;
  status: "TODO" | "IN_PROGRESS" | "IN_REVIEW" | "DONE" | "BLOCKED";
  priority: string;
  dueAt: string | null;
  assigneeId: string | null;
  assignee: { id: string; name: string; email: string } | null;
  _count: { subtasks: number; comments: number; attachments: number };
};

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

type AuditEvent = {
  id: string;
  actor: { name: string } | null;
  action: string;
  resourceType: string;
  resourceId: string;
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

function dateLabel(value: string | null) {
  if (!value) {
    return "No due date";
  }
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));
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
          <li key={milestone.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span>{milestone.title}{milestone.dueAt ? ` · ${dateLabel(milestone.dueAt)}` : ""}</span>
            {canManage ? (
              <label className="sr-only" htmlFor={`milestone-status-${milestone.id}`}>Status for {milestone.title}</label>
            ) : null}
            {canManage ? (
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
            ) : <span className="text-xs text-slate-500">{milestone.status}</span>}
          </li>
        ))}
        {!milestones.length ? <li className="py-2 text-xs text-slate-500">No milestones yet.</li> : null}
      </ul>
    </section>
  );
}

export function WorkspaceDashboard({ session }: { session: DashboardSession }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [tasksProjectId, setTasksProjectId] = useState("");
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [organizationMembers, setOrganizationMembers] = useState<OrganizationMember[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [jobStatus, setJobStatus] = useState<JobStatus | null>(null);
  const [projectName, setProjectName] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [invitationEmail, setInvitationEmail] = useState("");
  const [invitationRole, setInvitationRole] = useState("TEAM_MEMBER");
  const [teamName, setTeamName] = useState("");
  const [invitationToken, setInvitationToken] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const organizationId = session.organizationId;
  const organizationPath = organizationId
    ? `/organizations/${encodeURIComponent(organizationId)}`
    : "";
  const canManage = session.role === "ORGANIZATION_OWNER" || session.role === "PROJECT_MANAGER";
  const isOwner = session.role === "ORGANIZATION_OWNER";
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
          invitationResult,
          auditResult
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
            : Promise.resolve({ invitations: [] }),
          canViewAudit
            ? apiRequest<{ events: AuditEvent[] }>(`${organizationPath}/audit-logs?pageSize=25`)
            : Promise.resolve({ events: [] })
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
          setAuditEvents(auditResult.events);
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
  }, [organizationId, organizationPath, session.role, isOwner, canViewAudit]);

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
        { method: "POST", body: jsonBody({ title: taskTitle }) }
      );
      setTasks((current) => [task, ...current]);
      setTaskTitle("");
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
    return (
      <main id="overview" className="mx-auto max-w-7xl px-5 py-8 sm:px-8">
        <h1 className="text-2xl font-bold">Platform operations</h1>
        <p className="mt-2 text-sm text-slate-500">Live queue and durable outbox counts.</p>
        <InlineError message={error} />
        <section className="mt-6 grid gap-4 sm:grid-cols-2">
          {Object.entries(jobStatus?.jobs ?? {}).map(([status, count]) => (
            <article key={status} className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-sm capitalize text-slate-500">{status.replace("-", " ")}</p>
              <p className="mt-2 text-3xl font-bold">{count}</p>
            </article>
          ))}
          {Object.entries(jobStatus?.outbox ?? {}).map(([status, count]) => (
            <article key={`outbox-${status}`} className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-sm capitalize text-slate-500">Outbox {status}</p>
              <p className="mt-2 text-3xl font-bold">{count}</p>
            </article>
          ))}
        </section>
      </main>
    );
  }

  const unreadCount = notifications.filter((notification) => !notification.readAt).length;
  const selectedProject = projects.find((project) => project.id === selectedProjectId);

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
          <form onSubmit={createTask} className="mt-4 flex gap-2">
            <label className="sr-only" htmlFor="task-title">New task title</label>
            <input
              id="task-title"
              value={taskTitle}
              onChange={(event) => setTaskTitle(event.target.value)}
              required
              minLength={2}
              maxLength={200}
              placeholder="Add a task"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
              Add task
            </button>
          </form>
        ) : null}
        <ul className="mt-4 divide-y divide-slate-100">
          {(tasksProjectId === selectedProjectId ? tasks : []).map((task) => (
            <li key={task.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center">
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
                <strong>{team.name}</strong>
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
        <section id="audit-logs" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold">Audit activity</h2>
          <ul className="mt-3 divide-y divide-slate-100">
            {auditEvents.map((event) => (
              <li key={event.id} className="py-3 text-sm">
                <strong>{event.action}</strong>
                <span className="text-slate-600"> · {event.resourceType} · {event.actor?.name ?? "System"}</span>
                <p className="mt-1 text-xs text-slate-400">{dateLabel(event.createdAt)}</p>
              </li>
            ))}
            {!auditEvents.length ? <li className="py-3 text-sm text-slate-500">No audit events yet.</li> : null}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
