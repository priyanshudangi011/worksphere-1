"use client";

import type { FormEvent } from "react";

export type CollectionQuery = { page: number; search?: string; status?: string; sort?: string; priority?: string; unassigned?: string; assigneeId?: string };

export function collectionParams(query: CollectionQuery, pageSize = 20) {
  const params = new URLSearchParams({ page: String(query.page), pageSize: String(pageSize) });
  for (const [key, value] of Object.entries(query)) {
    if (key !== "page" && value) params.set(key, String(value));
  }
  return params.toString();
}

function label(value: string) {
  return value.toLowerCase().replaceAll("_", " ").replace(/^./, first => first.toUpperCase());
}

export function CollectionFilters({ name, statuses, sorts, priorities, assignees, onApply }: {
  name: string; statuses: string[]; sorts: readonly (readonly [string, string])[]; priorities?: string[];
  assignees?: Array<{ userId: string; user: { name: string } }>;
  onApply: (query: CollectionQuery) => void;
}) {
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const assignee = String(data.get("assignee") ?? "");
    onApply({ page: 1, search: String(data.get("search") ?? "").trim(), status: String(data.get("status") ?? ""),
      sort: String(data.get("sort") ?? ""), priority: String(data.get("priority") ?? ""),
      ...(assignee === "unassigned" ? { unassigned: "true" } : assignee ? { assigneeId: assignee } : {}) });
  }
  const field = "mt-1 block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm";
  return <form role="search" aria-label={`Filter ${name}`} onSubmit={apply}
    onReset={() => onApply({ page: 1 })}
    className="mt-4 grid min-w-0 gap-3 rounded-xl border border-violet-100 bg-violet-50/40 p-3 text-sm sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
    <label className="min-w-0 font-medium">Search {name}
      <input type="search" name="search" maxLength={100} className={field} />
    </label>
    <label className="min-w-0 font-medium">Status
      <select name="status" className={field}>
        <option value="">All statuses</option>
        {statuses.map(status => <option key={status} value={status}>{label(status)}</option>)}
      </select>
    </label>
    {priorities && <label className="min-w-0 font-medium">Priority
      <select name="priority" className={field}>
        <option value="">All priorities</option>
        {priorities.map(priority => <option key={priority} value={priority}>{label(priority)}</option>)}
      </select>
    </label>}
    {assignees && <label className="min-w-0 font-medium">Assignment
      <select name="assignee" className={field}>
        <option value="">All assignments</option>
        <option value="unassigned">Unassigned</option>
        {assignees.map(member => <option key={member.userId} value={member.userId}>{member.user.name}</option>)}
      </select>
    </label>}
    <label className="min-w-0 font-medium">Sort by
      <select name="sort" className={field}>
        {sorts.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
      </select>
    </label>
    <div className="flex flex-wrap items-end gap-2">
      <button className="owner-quick-action">Apply filters</button>
      <button type="reset" className="owner-text-link rounded p-2">Reset filters</button>
    </div>
  </form>;
}

export function CollectionPagination({ name, page, hasNext, loading, onPage }: {
  name: string; page: number; hasNext: boolean; loading: boolean; onPage: (page: number) => void;
}) {
  return <nav aria-label={`${name} pagination`} className="mt-3 flex flex-wrap items-center gap-2 text-sm">
    <button type="button" disabled={loading || page <= 1} onClick={() => onPage(page - 1)}
      className="owner-quick-action disabled:opacity-50">Previous</button>
    <span aria-live="polite" className="px-1 tabular-nums">Page {page}</span>
    <button type="button" disabled={loading || !hasNext} onClick={() => onPage(page + 1)}
      className="owner-quick-action disabled:opacity-50">Next</button>
  </nav>;
}
