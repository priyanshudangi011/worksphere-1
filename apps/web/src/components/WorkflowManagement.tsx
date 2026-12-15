"use client";

import { Workflow as WorkflowIcon } from "lucide-react";
import { ModuleHeading, StatusPill } from "./DashboardOverview";
import { useEffect, useState, type FormEvent } from "react";
import { apiRequest, jsonBody } from "@/lib/api";

type WorkflowConditions = {
  status?: "TODO" | "IN_PROGRESS" | "IN_REVIEW" | "DONE" | "BLOCKED";
  priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
};

type Workflow = {
  id: string;
  name: string;
  trigger: "TASK_CREATED" | "TASK_STATUS_CHANGED" | "MILESTONE_COMPLETED";
  conditions: WorkflowConditions | null;
  action: "NOTIFY_ASSIGNEE" | "NOTIFY_PROJECT_MANAGERS";
  actionConfig: { message?: string } | null;
  enabled: boolean;
};

type WorkflowExecution = {
  id: string;
  status: string;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
};

const taskStatuses: NonNullable<WorkflowConditions["status"]>[] = [
  "TODO",
  "IN_PROGRESS",
  "IN_REVIEW",
  "DONE",
  "BLOCKED"
];
const taskPriorities: NonNullable<WorkflowConditions["priority"]>[] = [
  "LOW",
  "MEDIUM",
  "HIGH",
  "URGENT"
];

function label(value: string) {
  return value.replaceAll("_", " ").toLowerCase();
}

function WorkflowExecutions({
  organizationPath,
  workflowId
}: {
  organizationPath: string;
  workflowId: string;
}) {
  const [executions, setExecutions] = useState<WorkflowExecution[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest<{ executions: WorkflowExecution[] }>(
      `${organizationPath}/workflows/${encodeURIComponent(workflowId)}/executions`
    )
      .then(({ executions: result }) => {
        if (active) {
          setExecutions(result);
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(requestError instanceof Error ? requestError.message : "Unable to load workflow executions.");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [organizationPath, workflowId]);

  if (loading) {
    return <p className="mt-2 text-xs text-slate-500" role="status">Loading executions…</p>;
  }
  if (error) {
    return <p className="mt-2 text-xs text-red-700" role="alert">{error}</p>;
  }
  if (!executions.length) {
    return <p className="mt-2 text-xs text-slate-500">No executions recorded.</p>;
  }
  return (
    <ul className="mt-2 space-y-2">
      {executions.map((execution) => (
        <li key={execution.id} className="text-xs text-slate-600">
          <strong>{label(execution.status)}</strong>
          <span> · {new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })
            .format(new Date(execution.createdAt))}</span>
          {execution.error ? <p className="mt-1 text-red-700">{execution.error}</p> : null}
        </li>
      ))}
    </ul>
  );
}

function WorkflowExecutionDetails({
  organizationPath,
  workflowId
}: {
  organizationPath: string;
  workflowId: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details className="mt-2" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-xs font-medium text-indigo-700">Recent executions</summary>
      {open ? <WorkflowExecutions organizationPath={organizationPath} workflowId={workflowId} /> : null}
    </details>
  );
}

export function WorkflowManagement({
  organizationPath,
  canManage,
  canViewExecutions
}: {
  organizationPath: string;
  canManage: boolean;
  canViewExecutions: boolean;
}) {
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState<Workflow["trigger"]>("TASK_CREATED");
  const [action, setAction] = useState<Workflow["action"]>("NOTIFY_ASSIGNEE");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest<{ workflows: Workflow[] }>(`${organizationPath}/workflows`)
      .then(({ workflows: result }) => {
        if (active) {
          setWorkflows(result);
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setLoadError(requestError instanceof Error ? requestError.message : "Unable to load workflows.");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [organizationPath, revision]);

  async function createWorkflow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    const conditions = {
      ...(status ? { status } : {}),
      ...(priority ? { priority } : {})
    };
    try {
      const { workflow } = await apiRequest<{ workflow: Workflow }>(
        `${organizationPath}/workflows`,
        {
          method: "POST",
          body: jsonBody({
            name,
            trigger,
            action,
            conditions: Object.keys(conditions).length ? conditions : null,
            actionConfig: message.trim() ? { message: message.trim() } : null
          })
        }
      );
      setWorkflows((current) => [workflow, ...current]);
      setName("");
      setStatus("");
      setPriority("");
      setMessage("");
      setNotice("Workflow created.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create workflow.");
    } finally {
      setSaving(false);
    }
  }

  async function setWorkflowEnabled(workflow: Workflow, enabled: boolean) {
    setError("");
    setNotice("");
    try {
      const { workflow: updated } = await apiRequest<{ workflow: Workflow }>(
        `${organizationPath}/workflows/${encodeURIComponent(workflow.id)}`,
        { method: "PATCH", body: jsonBody({ enabled }) }
      );
      setWorkflows((current) => current.map((item) => item.id === updated.id ? updated : item));
      setNotice(`Workflow ${enabled ? "enabled" : "paused"}.`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update workflow.");
    }
  }

  async function deleteWorkflow(workflow: Workflow) {
    if (!window.confirm(`Delete the workflow "${workflow.name}"?`)) {
      return;
    }
    setError("");
    setNotice("");
    try {
      await apiRequest(`${organizationPath}/workflows/${encodeURIComponent(workflow.id)}`, {
        method: "DELETE"
      });
      setWorkflows((current) => current.filter((item) => item.id !== workflow.id));
      setNotice("Workflow deleted.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to delete workflow.");
    }
  }

  return (
    <section id="workflows" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <ModuleHeading Icon={WorkflowIcon} title="Workflow rules"
        description={canManage ? "Automate notifications for organization events." : "View organization notification rules."} />
      {error ? <p className="mt-3 text-sm text-red-700" role="alert">{error}</p> : null}
      {notice ? <p className="mt-3 text-sm text-emerald-700" role="status">{notice}</p> : null}

      {canManage ? (
        <form onSubmit={createWorkflow} className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-2">
          <label className="text-sm font-medium text-slate-700">
            Rule name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              minLength={2}
              maxLength={120}
              className="mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Trigger
            <select
              value={trigger}
              onChange={(event) => {
                const nextTrigger = event.target.value as Workflow["trigger"];
                setTrigger(nextTrigger);
                if (nextTrigger === "MILESTONE_COMPLETED") {
                  setStatus("");
                  setPriority("");
                }
              }}
              className="mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="TASK_CREATED">Task created</option>
              <option value="TASK_STATUS_CHANGED">Task status changed</option>
              <option value="MILESTONE_COMPLETED">Milestone completed</option>
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            Action
            <select
              value={action}
              onChange={(event) => setAction(event.target.value as Workflow["action"])}
              className="mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="NOTIFY_ASSIGNEE">Notify assignee</option>
              <option value="NOTIFY_PROJECT_MANAGERS">Notify project managers</option>
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            Task status condition
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              disabled={trigger === "MILESTONE_COMPLETED"}
              className="mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm disabled:opacity-60"
            >
              <option value="">Any status</option>
              {taskStatuses.map((value) => <option key={value} value={value}>{label(value)}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            Task priority condition
            <select
              value={priority}
              onChange={(event) => setPriority(event.target.value)}
              disabled={trigger === "MILESTONE_COMPLETED"}
              className="mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm disabled:opacity-60"
            >
              <option value="">Any priority</option>
              {taskPriorities.map((value) => <option key={value} value={value}>{label(value)}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700 sm:col-span-2">
            Notification message (optional)
            <input
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={500}
              className="mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={saving}
            className="w-fit rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {saving ? "Creating…" : "Create workflow"}
          </button>
        </form>
      ) : null}

      {loading ? (
        <p className="mt-4 text-sm text-slate-500" role="status">Loading workflows…</p>
      ) : loadError ? <div className="owner-empty mt-4"><p role="alert">{loadError}</p>
        <button type="button" className="owner-text-link mt-2" onClick={() => { setLoading(true); setLoadError(""); setRevision(current => current + 1); }}>Retry workflows</button>
      </div> : workflows.length ? (
        <ul className="mt-4 divide-y divide-slate-100">
          {workflows.map((workflow) => (
            <li key={workflow.id} className="py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2"><h3 className="break-words text-sm font-semibold">{workflow.name}</h3>
                    <StatusPill status={workflow.enabled ? "ENABLED" : "PAUSED"} />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {label(workflow.trigger)} · {label(workflow.action)}
                    {workflow.conditions?.status ? ` · ${label(workflow.conditions.status)}` : ""}
                    {workflow.conditions?.priority ? ` · ${label(workflow.conditions.priority)}` : ""}
                  </p>
                </div>
                {canManage ? (
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => void setWorkflowEnabled(workflow, !workflow.enabled)}
                      className="text-xs font-semibold text-indigo-700 hover:underline"
                    >
                      {workflow.enabled ? "Pause" : "Enable"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteWorkflow(workflow)}
                      className="text-xs font-semibold text-red-700 hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                ) : null}
              </div>
              {canViewExecutions ? (
                <WorkflowExecutionDetails organizationPath={organizationPath} workflowId={workflow.id} />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-slate-500">No workflows configured.</p>
      )}
    </section>
  );
}
