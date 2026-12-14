"use client";

import { useState, type FormEvent } from "react";
import { Users } from "lucide-react";
import { apiRequest, jsonBody } from "@/lib/api";
import { DashboardPanel } from "./DashboardOverview";

export type ProjectMember = {
  userId: string;
  role: "PROJECT_MANAGER" | "MEMBER";
  user: { name: string; email: string };
};

export function ProjectMembershipPanel({ path, members, candidates, canEdit, loading, failed, onRefresh }: {
  path: string;
  members: ProjectMember[];
  candidates: Pick<ProjectMember, "userId" | "user">[];
  canEdit: boolean;
  loading: boolean;
  failed: boolean;
  onRefresh: () => Promise<unknown>;
}) {
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState<ProjectMember["role"]>("MEMBER");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const available = candidates.filter(candidate => !members.some(member => member.userId === candidate.userId));

  async function save(event?: FormEvent<HTMLFormElement>, remove?: ProjectMember) {
    event?.preventDefault();
    if (!canEdit || busy || (remove ? !window.confirm(`Remove ${remove.user.name} from this project? Their existing task assignments and audit history will be kept.`) :
      !available.some(candidate => candidate.userId === userId))) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (remove) {
        await apiRequest(`${path}/${encodeURIComponent(remove.userId)}`, { method: "DELETE" });
      } else {
        await apiRequest(path, { method: "PUT", body: jsonBody({ userId, role }) });
        setUserId("");
      }
      await onRefresh();
      setNotice(remove ? "Project member removed." : "Project member added.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to update project membership.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DashboardPanel title="Project members" Icon={Users} description="People with membership in this project.">
      {notice && <p role="status" className="mt-3 text-sm text-emerald-800">{notice}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}
      {loading ? <p role="status" className="owner-empty mt-4">Loading project membership…</p> : failed ? (
        <div role="alert" className="owner-empty mt-4">
          Unable to load project membership. <button type="button" className="owner-text-link" onClick={() => void onRefresh()}>Retry membership</button>
        </div>
      ) : <>
        {members.length ? <ul className="mt-3 divide-y divide-slate-100">
          {members.map(member => <li key={member.userId} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div className="min-w-0 break-words text-sm">
              <p className="font-medium">{member.user.name}</p>
              <p className="text-xs text-slate-600">{member.role === "PROJECT_MANAGER" ? "Project manager" : "Member"}</p>
            </div>
            {canEdit && <button type="button" disabled={busy} aria-label={`Remove ${member.user.name} from project`}
              className="rounded-md border border-slate-200 px-3 py-1.5 text-sm text-red-800 disabled:opacity-60"
              onClick={() => void save(undefined, member)}>Remove</button>}
          </li>)}
        </ul> : <p className="owner-empty mt-4">No project members.</p>}
        {canEdit && (available.length ? <form onSubmit={save} className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_auto_auto]">
          <label className="min-w-0 text-sm font-medium">Organization member
            <select required value={userId} disabled={busy} onChange={event => setUserId(event.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-sm">
              <option value="">Select a member</option>
              {available.map(candidate => <option key={candidate.userId} value={candidate.userId}>{candidate.user.name} ({candidate.user.email})</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">Project role
            <select value={role} disabled={busy} onChange={event => setRole(event.target.value as ProjectMember["role"])}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-sm">
              <option value="MEMBER">Member</option><option value="PROJECT_MANAGER">Project manager</option>
            </select>
          </label>
          <button disabled={busy || !userId} className="owner-quick-action self-end justify-center disabled:opacity-60">Add project member</button>
        </form> : <p className="mt-3 text-sm text-slate-600">No other organization members available to add.</p>)}
      </>}
    </DashboardPanel>
  );
}
