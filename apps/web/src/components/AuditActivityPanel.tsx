"use client";

import { useEffect, useState, type FormEvent } from "react";
import { apiRequest } from "@/lib/api";

type AuditEvent = {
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
  }, [organizationPath, page, pagination.pageSize, resourceType, action]);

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
        <h2 className="font-semibold">Audit activity</h2>
        <p className="mt-1 text-sm text-slate-500">Read-only organization activity with server-side filters.</p>
      </div>
      <form onSubmit={applyFilters} className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto]">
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

      {error ? <p className="mt-3 text-sm text-red-700" role="alert">{error}</p> : null}
      {loading ? (
        <p className="mt-4 text-sm text-slate-500" role="status">Loading audit activity…</p>
      ) : events.length ? (
        <>
          <ul className="mt-3 divide-y divide-slate-100">
            {events.map((event) => (
              <li key={event.id} className="py-3 text-sm">
                <strong>{event.action}</strong>
                <span className="text-slate-600"> · {event.resourceType} · {event.actor?.name ?? "System"}</span>
                <p className="mt-1 text-xs text-slate-400">{dateLabel(event.createdAt)}</p>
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
