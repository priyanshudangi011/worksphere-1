"use client";

import { Bell } from "lucide-react";
import { useState } from "react";
import { DashboardPanelState, ModuleHeading, StatusPill } from "./DashboardOverview";

export type WorkspaceNotification = {
  id: string; type: string; title: string; body: string; readAt: string | null; createdAt: string;
};

const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function WorkspaceNotifications({ notifications, available, readOnly, onRetry, onToggle }: {
  notifications: WorkspaceNotification[];
  available: boolean;
  readOnly: boolean;
  onRetry: () => void;
  onToggle: (notification: WorkspaceNotification) => Promise<void>;
}) {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const visible = unreadOnly ? notifications.filter(item => !item.readAt) : notifications;

  async function update(item: WorkspaceNotification) {
    if (pending || readOnly) return;
    setPending(item.id);
    setError("");
    try {
      await onToggle(item);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update notification.");
    } finally {
      setPending(null);
    }
  }

  return <section id="notifications" aria-labelledby="notifications-title" className="owner-card min-w-0 p-5 sm:p-6">
    <ModuleHeading id="notifications-title" title="Notifications" Icon={Bell} description="Showing up to 50 recent notifications in this workspace."
      actions={<label className="flex items-center gap-2 text-sm font-medium text-slate-700">
        <input type="checkbox" className="size-4 accent-violet-700" checked={unreadOnly} disabled={!available}
          onChange={event => setUnreadOnly(event.target.checked)} /> Unread only
      </label>} />
    {error && <p className="mt-3 text-sm text-red-800" role="alert">{error}</p>}
    <DashboardPanelState state={available ? "ready" : "error"} name="notifications" onRetry={onRetry}
      empty={unreadOnly ? "No unread notifications in the latest 50." : "No notifications yet."}>
      {visible.length > 0 ? <ul className="mt-4 divide-y divide-slate-100">
        {visible.map(item => <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
          <div className="min-w-0 flex-[1_1_14rem]">
            <div className="flex flex-wrap items-center gap-2">
              <p className="break-words text-sm font-semibold">{item.title}</p>
              {!item.readAt && <StatusPill status="UNREAD" />}
            </div>
            <p className="mt-1 break-words text-sm text-slate-600">{item.body}</p>
            <time dateTime={item.createdAt} className="mt-1 block text-xs text-slate-600">{timestamp.format(new Date(item.createdAt))}</time>
          </div>
          {!readOnly && <button type="button" disabled={pending !== null} onClick={() => void update(item)}
            className="owner-quick-action disabled:opacity-50">
            {pending === item.id ? "Updating…" : item.readAt ? "Mark unread" : "Mark read"}
          </button>}
        </li>)}
      </ul> : null}
    </DashboardPanelState>
  </section>;
}
