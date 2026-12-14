"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import { CollectionPagination, collectionParams } from "./CollectionControls";
import type { Task } from "./TaskDetails";

export function TaskParentPicker({ collectionPath, taskId, value, currentLabel, disabled, onChange }: {
  collectionPath: string; taskId: string; value: string; currentLabel?: string; disabled: boolean;
  onChange: (id: string) => void;
}) {
  const [query, setQuery] = useState({ page: 1, search: "" });
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<{ id: string; title: string }>();
  const candidates = useQuery({
    queryKey: ["parent-candidates", collectionPath, taskId, query],
    queryFn: ({ signal }) => apiRequest<{ tasks: Pick<Task, "id" | "title">[]; pagination: { hasNext: boolean } }>(
      `${collectionPath}/${encodeURIComponent(taskId)}/parent-candidates?${collectionParams(query)}`, { signal, cache: "no-store" }
    ),
    retry: false
  });
  const tasks = candidates.data?.tasks ?? [];
  return <fieldset disabled={disabled} className="min-w-0 space-y-2 rounded-lg border border-slate-200 p-3 sm:col-span-2">
    <legend className="px-1 text-xs font-semibold">Task hierarchy</legend>
    <label className="block text-xs font-medium">Search parent tasks
      <input type="search" maxLength={100} value={search} onChange={event => setSearch(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Enter") {
            event.preventDefault();
            setQuery({ page: 1, search: search.trim() });
          }
        }}
        className="mt-1 block w-full rounded border border-slate-300 bg-white p-2 text-sm" />
    </label>
    <button type="button" className="owner-quick-action" onClick={() => setQuery({ page: 1, search: search.trim() })}>Find parents</button>
    {candidates.isPending && <p className="text-xs text-slate-600" role="status">Loading parent tasks…</p>}
    {candidates.isError && <p className="text-xs text-red-800" role="alert">Unable to load parent tasks.{" "}
      <button type="button" className="owner-text-link" onClick={() => void candidates.refetch()}>Retry parent search</button>
    </p>}
    {!candidates.isPending && !candidates.isError && !tasks.length && <p className="text-xs text-slate-600">No other tasks on this page.</p>}
    <label className="block text-xs font-medium">Parent task
      <select value={value} onChange={event => {
        const id = event.target.value;
        const selected = tasks.find(task => task.id === id);
        if (selected) setChosen(selected);
        onChange(id);
      }} className="mt-1 block w-full rounded border border-slate-300 bg-white p-2 text-sm">
        <option value="">No parent</option>
        {value && !tasks.some(task => task.id === value) &&
          <option value={value}>{chosen?.id === value ? chosen.title : currentLabel ?? "Current parent (outside results)"}</option>}
        {tasks.map(task => <option key={task.id} value={task.id}>{task.title}</option>)}
      </select>
    </label>
    <CollectionPagination name="Parent tasks" page={query.page} hasNext={candidates.data?.pagination.hasNext ?? false}
      loading={candidates.isFetching} onPage={page => setQuery(current => ({ ...current, page }))} />
  </fieldset>;
}
