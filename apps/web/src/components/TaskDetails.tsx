"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, GitBranch, Plus, X } from "lucide-react";
import { ApiRequestError, apiRequest, jsonBody } from "@/lib/api";
import type { ProjectMember } from "./ProjectMembershipPanel";

export type Task = {
  id: string;
  parentId: string | null;
  version: number;
  title: string;
  description: string | null;
  status: "TODO" | "IN_PROGRESS" | "IN_REVIEW" | "DONE" | "BLOCKED";
  priority: string;
  dueAt: string | null;
  updatedAt?: string;
  assigneeId: string | null;
  assignee: { id: string; name: string; email: string } | null;
  _count: { subtasks: number; comments: number; attachments: number };
};

type TaskWithChildren = Task & { subtasks: Task[] };
const taskStatuses: Task["status"][] = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED"];

export function TaskDetails({ collectionPath, initialId, canManage, memberId, projectMembers, membersLoaded, revision,
  onClose, onChanged, renderEditor }: {
  collectionPath: string;
  initialId: string;
  canManage: boolean;
  memberId?: string;
  projectMembers: ProjectMember[];
  membersLoaded: boolean;
  revision: number;
  onClose: () => void;
  onChanged: () => void;
  renderEditor: (task: Task) => ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [trail, setTrail] = useState([initialId]);
  const taskId = trail[trail.length - 1];
  const client = useQueryClient();
  const detail = useQuery({
    queryKey: ["task-detail", collectionPath, revision, taskId],
    queryFn: ({ signal }) => apiRequest<{ task: TaskWithChildren }>(
      `${collectionPath}/${encodeURIComponent(taskId)}`, { signal, cache: "no-store" }
    ),
    retry: false,
    // Keep the current editor mounted during same-task invalidation so its draft survives.
    placeholderData: (previous, query) => query?.queryKey[3] === taskId ? previous : undefined
  });
  const task = detail.data?.task;
  const parentId = task?.parentId;
  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);
  useEffect(() => { heading.current?.focus(); }, [taskId]);

  function refresh() {
    void client.invalidateQueries({ queryKey: ["task-detail", collectionPath] });
    onChanged();
  }

  function openRelated(id: string) {
    setTrail(previous => {
      const index = previous.indexOf(id);
      return index === -1 ? [...previous, id] : previous.slice(0, index + 1);
    });
  }

  return (
    <dialog ref={dialog} aria-labelledby="task-details-title" onCancel={event => { event.preventDefault(); onClose(); }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[min(44rem,calc(100%-1.5rem))] overflow-y-auto rounded-2xl border border-violet-100 bg-white p-4 text-slate-900 shadow-xl backdrop:bg-slate-950/55 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {trail.length > 1 && <button type="button" className="owner-text-link mb-2"
            onClick={() => setTrail(previous => previous.slice(0, -1))}><ArrowLeft size={14} /> Back to previous task</button>}
          <h2 id="task-details-title" ref={heading} tabIndex={-1} className="break-words text-xl font-bold">{task?.title ?? "Task details"}</h2>
        </div>
        <button type="button" aria-label="Close task details" className="owner-quick-action" onClick={onClose}><X size={18} aria-hidden="true" /></button>
      </div>
      {detail.isPending ? <p role="status" className="owner-empty mt-4">Loading task details…</p> :
        detail.isError ? <div role="alert" className="owner-empty mt-4">
          {detail.error instanceof ApiRequestError && detail.error.status === 404 ? "This task is unavailable or outside your access." : "Unable to load task details."}
          {" "}<button type="button" className="owner-text-link" onClick={() => void detail.refetch()}>Retry task details</button>
        </div> : task && <>
          <p className="mt-2 text-sm text-slate-600">{task.priority} · {task.status.replaceAll("_", " ")} · {task.assignee?.name ?? "Unassigned"}</p>
          {task.dueAt && <p className="mt-1 text-sm text-slate-600">Due <time dateTime={task.dueAt}>
            {new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(Date.parse(task.dueAt))}
          </time></p>}
          {task.description && <p className="mt-3 whitespace-pre-wrap break-words text-sm">{task.description}</p>}
          {parentId && <button type="button" className="owner-text-link mt-3" onClick={() => openRelated(parentId)}>Open parent task</button>}
          <div className="mt-4" key={task.id}>
            {canManage ? renderEditor(task) : memberId && task.assigneeId === memberId &&
              <DetailStatus task={task} path={`${collectionPath}/${encodeURIComponent(task.id)}/status`}
                onChanged={refresh} reload={async () => (await detail.refetch()).isSuccess} />}
            <section aria-labelledby="task-subtasks-title" className="mt-5 border-t border-slate-200 pt-4">
              <h3 id="task-subtasks-title" className="flex items-center gap-2 text-sm font-semibold"><GitBranch size={17} className="text-violet-700" aria-hidden="true" /> Subtasks</h3>
              {task.subtasks.length ? <ul className="mt-2 divide-y divide-slate-100">
                {task.subtasks.map(child => <li key={child.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <button type="button" className="owner-text-link break-words text-left" onClick={() => openRelated(child.id)}>{child.title}</button>
                  <span className="text-xs text-slate-600">{child.assignee?.name ?? "Unassigned"} · {child._count.subtasks} subtasks</span>
                </li>)}
              </ul> : <p className="owner-empty mt-3">No visible subtasks.</p>}
              {canManage && <AddSubtask collectionPath={collectionPath} parentId={task.id}
                members={projectMembers} membersLoaded={membersLoaded} onChanged={refresh} />}
            </section>
          </div>
        </>}
    </dialog>
  );
}

function DetailStatus({ task, path, onChanged, reload }: {
  task: Task; path: string; onChanged: () => void; reload: () => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  async function update(status: Task["status"]) {
    setBusy(true);
    setError("");
    try {
      await apiRequest(path, { method: "PATCH", body: jsonBody({ version: task.version, status }) });
      onChanged();
    } catch (error) {
      setConflict(error instanceof ApiRequestError && error.status === 409);
      setError(error instanceof Error ? error.message : "Unable to update task status.");
    } finally {
      setBusy(false);
    }
  }
  return <div className="space-y-2">
    <label className="flex flex-wrap items-center gap-2 text-sm font-semibold">Task status
      <select value={task.status} disabled={busy || conflict} onChange={event => void update(event.target.value as Task["status"])}
        className="rounded-lg border border-slate-300 bg-white p-2 text-sm">
        {taskStatuses.map(status => <option key={status}>{status}</option>)}
      </select>
    </label>
    {error && <p role="alert" className="text-sm text-red-800">{error}
      {conflict && <> <button type="button" disabled={busy} className="owner-text-link" onClick={async () => {
        setBusy(true);
        if (await reload()) {
          setConflict(false);
          setError("");
        }
        setBusy(false);
      }}>Reload task status</button></>}
    </p>}
  </div>;
}

function AddSubtask({ collectionPath, parentId, members, membersLoaded, onChanged }: {
  collectionPath: string; parentId: string; members: ProjectMember[]; membersLoaded: boolean; onChanged: () => void;
}) {
  const [title, setTitle] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await apiRequest(collectionPath, { method: "POST", body: jsonBody({ parentId, title: title.trim(), assigneeId: assigneeId || null }) });
      setTitle("");
      setAssigneeId("");
      onChanged();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to create the subtask.");
    } finally {
      setBusy(false);
    }
  }
  return <form aria-label="Create subtask" onSubmit={submit} className="mt-4 grid gap-3 rounded-xl bg-violet-50/70 p-3 sm:grid-cols-2">
    <label className="text-sm font-medium">Subtask title
      <input required minLength={2} maxLength={200} value={title} disabled={busy} onChange={event => setTitle(event.target.value)}
        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2" />
    </label>
    <label className="text-sm font-medium">Subtask assignee
      <select value={assigneeId} disabled={busy || !membersLoaded} onChange={event => setAssigneeId(event.target.value)}
        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2">
        <option value="">Unassigned</option>
        {members.map(member => <option key={member.userId} value={member.userId}>{member.user.name}</option>)}
      </select>
    </label>
    <button type="submit" disabled={busy || title.trim().length < 2 || (Boolean(assigneeId) && !membersLoaded)}
      className="owner-quick-action w-fit disabled:opacity-60"><Plus size={15} aria-hidden="true" /> {busy ? "Adding…" : "Add subtask"}</button>
    {error && <p role="alert" className="text-sm text-red-800 sm:col-span-2">{error}</p>}
  </form>;
}
