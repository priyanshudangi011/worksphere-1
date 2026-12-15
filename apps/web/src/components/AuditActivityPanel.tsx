"use client";

import { ShieldCheck } from "lucide-react";
import { ModuleHeading, StatusPill } from "./DashboardOverview";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { apiRequest } from "@/lib/api";

export type AuditEvent = {
  id: string;
  actor: { name: string } | null;
  action: string;
  resourceType: string;
  resourceId: string;
  createdAt: string;
};

type AuditPage = {
  page: number;
  pageSize: number;
  total: number;
};

export function useRecentAuditActivity(organizationPath: string, revision: number) {
  return useQuery({
    queryKey: ["overview-audit-activity", organizationPath, revision],
    queryFn: ({ signal }) => apiRequest<{ events: AuditEvent[]; pagination: AuditPage }>(
      `${organizationPath}/audit-logs?page=1&pageSize=4`, { signal, cache: "no-store" }
    ),
    enabled: Boolean(organizationPath),
    gcTime: 60_000,
    retry: false
  });
}

function dateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })
    .format(new Date(value));
}

export function AuditActivityPanel({ organizationPath }: { organizationPath: string }) {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [pagination, setPagination] = useState<AuditPage>({ page: 1, pageSize: 25, total: 0 });
  const [page, setPage] = useState(1);
  const [resourceTypeInput, setResourceTypeInput] = useState("");
  const [actionInput, setActionInput] = useState("");
  const [resourceType, setResourceType] = useState("");
  const [action, setAction] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    async function loadEvents() {
      setLoading(true);
      setError("");
      const query = new URLSearchParams({ page: String(page), pageSize: String(pagination.pageSize) });
      if (resourceType) {
        query.set("resourceType", resourceType);
      }
      if (action) {
        query.set("action", action);
      }
      try {
        const result = await apiRequest<{ events: AuditEvent[]; pagination: AuditPage }>(
          `${organizationPath}/audit-logs?${query.toString()}`
        );
        if (active) {
          setEvents(result.events);
          setPagination(result.pagination);
        }
      } catch (requestError) {
        if (active) {
          setError(requestError instanceof Error ? requestError.message : "Unable to load audit events.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }
    void loadEvents();
    return () => {
      active = false;
    };
  }, [organizationPath, page, pagination.pageSize, resourceType, action, revision]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setResourceType(resourceTypeInput.trim());
    setAction(actionInput.trim());
  }

  function clearFilters() {
    setResourceTypeInput("");
    setActionInput("");
    setResourceType("");
    setAction("");
    setPage(1);
  }

  return (
    <section id="activity" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div id="audit-logs">
        <ModuleHeading Icon={ShieldCheck} title="Audit activity" description="Review organization events and narrow results by resource type or action." />
      </div>
      <form onSubmit={applyFilters} className="mt-4 grid gap-3 rounded-xl border border-violet-100 bg-violet-50/50 p-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto]">
        <label className="text-xs font-medium text-slate-700">
          Resource type
          <input
            value={resourceTypeInput}
            onChange={(event) => setResourceTypeInput(event.target.value)}
            maxLength={64}
            placeholder="e.g. task"
            className="mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="text-xs font-medium text-slate-700">
          Action
          <input
            value={actionInput}
            onChange={(event) => setActionInput(event.target.value)}
            maxLength={128}
            placeholder="e.g. task.status_changed"
            className="mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <button className="self-end rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
          Apply filters
        </button>
        <button
          type="button"
          onClick={clearFilters}
          className="self-end rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Clear
        </button>
      </form>

      {loading ? (
        <p className="mt-4 text-sm text-slate-500" role="status">Loading audit activity…</p>
      ) : error ? <div className="owner-empty mt-4"><p role="alert">{error}</p>
        <button type="button" className="owner-text-link mt-2" onClick={() => setRevision(current => current + 1)}>Retry audit log</button>
      </div> : events.length ? (
        <>
          <ul className="mt-3 divide-y divide-slate-100">
            {events.map((event) => (
              <li key={event.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{event.action}</p>
                  <p className="mt-1 text-xs text-slate-600">{event.actor?.name ?? "System"}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill status={event.resourceType.toUpperCase()} />
                  <time dateTime={event.createdAt} className="text-xs text-slate-600">{dateLabel(event.createdAt)}</time>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              Showing {((page - 1) * pagination.pageSize) + 1}–{Math.min(page * pagination.pageSize, pagination.total)} of {pagination.total}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page === 1}
                onClick={() => setPage((current) => current - 1)}
                className="rounded border border-slate-300 px-3 py-1.5 text-xs disabled:opacity-50"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page * pagination.pageSize >= pagination.total}
                onClick={() => setPage((current) => current + 1)}
                className="rounded border border-slate-300 px-3 py-1.5 text-xs disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        </>
      ) : (
        <p className="mt-4 text-sm text-slate-500">
          {resourceType || action ? "No audit events match these filters." : "No audit events yet."}
        </p>
      )}
    </section>
  );
}
