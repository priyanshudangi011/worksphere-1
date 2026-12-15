"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Activity, Building2, ClipboardList, FolderKanban, Users } from "lucide-react";
import { DashboardHeading, DashboardMetrics, DashboardPanel, DashboardPanelState, ModuleHeading } from "./DashboardOverview";
import { apiRequest } from "@/lib/api";

type JobStatus = {
  jobs: Record<string, number>;
  outbox: Record<string, number>;
};

type AdminSummary = {
  users: number;
  organizations: number;
  projects: number;
  tasks: number;
};

type Pagination = {
  page: number;
  pageSize: number;
  total: number;
};

type OrganizationRow = {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  _count: { memberships: number; projects: number };
};

type UserRow = {
  id: string;
  name: string;
  email: string;
  platformRole: "USER" | "PLATFORM_ADMIN";
  createdAt: string;
  _count: { memberships: number };
};

type FailedOutboxEvent = {
  id: string;
  eventType: string;
  attempts: number;
  lastError: string | null;
  createdAt: string;
};

function InlineError({ message }: { message: string }) {
  return message ? <p className="mt-3 text-sm text-red-700" role="alert">{message}</p> : null;
}

function PageControls({
  pagination,
  onPageChange
}: {
  pagination: Pagination;
  onPageChange: (page: number) => void;
}) {
  const firstItem = pagination.total ? (pagination.page - 1) * pagination.pageSize + 1 : 0;
  const lastItem = Math.min(pagination.page * pagination.pageSize, pagination.total);
  return (
    <div className="mt-3 flex items-center justify-between gap-3">
      <p className="text-xs text-slate-500">Showing {firstItem}–{lastItem} of {pagination.total}</p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pagination.page <= 1}
          onClick={() => onPageChange(pagination.page - 1)}
          className="rounded border border-slate-300 px-3 py-1.5 text-xs disabled:opacity-50"
        >
          Previous
        </button>
        <button
          type="button"
          disabled={lastItem >= pagination.total}
          onClick={() => onPageChange(pagination.page + 1)}
          className="rounded border border-slate-300 px-3 py-1.5 text-xs disabled:opacity-50"
        >
          Next
        </button>
      </div>
    </div>
  );
}

function dateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));
}

export function PlatformAdminDashboard({
  jobStatus,
  jobError,
  onRetryJobs
}: {
  jobStatus: JobStatus | null;
  jobError: string;
  onRetryJobs: () => void;
}) {
  const [summary, setSummary] = useState<AdminSummary | null>(null);
  const [organizations, setOrganizations] = useState<OrganizationRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [failedEvents, setFailedEvents] = useState<FailedOutboxEvent[]>([]);
  const [organizationPagination, setOrganizationPagination] = useState<Pagination>({
    page: 1,
    pageSize: 10,
    total: 0
  });
  const [userPagination, setUserPagination] = useState<Pagination>({
    page: 1,
    pageSize: 10,
    total: 0
  });
  const [organizationPage, setOrganizationPage] = useState(1);
  const [userPage, setUserPage] = useState(1);
  const [organizationSearchInput, setOrganizationSearchInput] = useState("");
  const [organizationSearch, setOrganizationSearch] = useState("");
  const [userSearchInput, setUserSearchInput] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loadRevision, setLoadRevision] = useState(0);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    async function loadPlatformData() {
      setLoading(true);
      setLoadError("");
      const organizationQuery = new URLSearchParams({
        page: String(organizationPage),
        pageSize: "10"
      });
      const userQuery = new URLSearchParams({ page: String(userPage), pageSize: "10" });
      if (organizationSearch) {
        organizationQuery.set("search", organizationSearch);
      }
      if (userSearch) {
        userQuery.set("search", userSearch);
      }
      try {
        const [summaryResult, organizationsResult, usersResult, outboxResult] = await Promise.all([
          apiRequest<AdminSummary>("/admin/summary"),
          apiRequest<{ organizations: OrganizationRow[]; pagination: Pagination }>(
            `/admin/organizations?${organizationQuery.toString()}`
          ),
          apiRequest<{ users: UserRow[]; pagination: Pagination }>(
            `/admin/users?${userQuery.toString()}`
          ),
          apiRequest<{ events: FailedOutboxEvent[] }>("/admin/jobs/outbox/failed")
        ]);
        if (active) {
          setSummary(summaryResult);
          setOrganizations(organizationsResult.organizations);
          setOrganizationPagination(organizationsResult.pagination);
          setUsers(usersResult.users);
          setUserPagination(usersResult.pagination);
          setFailedEvents(outboxResult.events);
        }
      } catch (requestError) {
        if (active) {
          setLoadError(requestError instanceof Error ? requestError.message : "Unable to load platform data.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }
    void loadPlatformData();
    return () => {
      active = false;
    };
  }, [organizationPage, organizationSearch, userPage, userSearch, loadRevision]);

  function applyOrganizationSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOrganizationPage(1);
    setOrganizationSearch(organizationSearchInput.trim());
  }

  function applyUserSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUserPage(1);
    setUserSearch(userSearchInput.trim());
  }

  async function retryOutboxEvent(event: FailedOutboxEvent) {
    if (!window.confirm(`Retry failed event ${event.eventType}?`)) {
      return;
    }
    setRetryingId(event.id);
    setError("");
    setNotice("");
    try {
      await apiRequest(`/admin/jobs/outbox/${encodeURIComponent(event.id)}/retry`, { method: "POST" });
      setFailedEvents((current) => current.filter((item) => item.id !== event.id));
      setNotice("Outbox event queued for retry.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to retry outbox event.");
    } finally {
      setRetryingId("");
    }
  }

  return (
    <main id="overview" className="mx-auto max-w-7xl space-y-8 px-5 py-8 sm:px-8">
      <DashboardHeading eyebrow="Platform administrator" title="Platform overview"
        description="Organization and account directories, platform totals, and background operations." />
      <InlineError message={loadError || error || jobError} />
      {loadError && <button type="button" className="owner-text-link" onClick={() => setLoadRevision(current => current + 1)}>
        Retry platform data
      </button>}
      {notice ? <p className="text-sm text-emerald-700" role="status">{notice}</p> : null}

      <DashboardMetrics id="reports" label="Platform reports" metrics={[
        { label: "Users", value: loadError ? undefined : summary?.users, Icon: Users, loading },
        { label: "Organizations", value: loadError ? undefined : summary?.organizations, Icon: Building2, loading },
        { label: "Projects", value: loadError ? undefined : summary?.projects, Icon: FolderKanban, loading },
        { label: "Tasks", value: loadError ? undefined : summary?.tasks, Icon: ClipboardList, loading }
      ]} />
      <DashboardPanel title="Recent outbox failures" Icon={Activity} description="Up to four of the latest failed events."
        link={{ href: "#jobs", label: "Open queue and outbox" }}>
        <DashboardPanelState state={loading ? "loading" : loadError ? "error" : "ready"}
          name="outbox activity" empty="No failed outbox events.">
          {failedEvents.length ? <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {failedEvents.slice(0, 4).map(event => <li key={event.id} className="flex flex-wrap justify-between gap-2 py-3">
              <span className="min-w-0 break-words font-medium">{event.eventType} · {event.attempts} attempts</span>
              <time className="text-xs text-slate-600" dateTime={event.createdAt}>{dateLabel(event.createdAt)}</time>
            </li>)}
          </ul> : null}
        </DashboardPanelState>
      </DashboardPanel>

      <section id="organizations" className="owner-card min-w-0 p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <ModuleHeading title="Organizations" Icon={Building2} description="Platform-wide organization directory." />
          <form onSubmit={applyOrganizationSearch} className="flex w-full min-w-0 gap-2 sm:w-auto">
            <label className="sr-only" htmlFor="admin-organization-search">Search organizations</label>
            <input
              id="admin-organization-search"
              value={organizationSearchInput}
              onChange={(event) => setOrganizationSearchInput(event.target.value)}
              maxLength={100}
              placeholder="Search organizations"
              className="min-w-0 flex-1 rounded border border-slate-300 px-3 py-2 text-sm"
            />
            <button className="rounded border border-slate-300 px-3 py-2 text-xs font-semibold">Search</button>
          </form>
        </div>
        {loading ? <p className="mt-4 text-sm text-slate-500" role="status">Loading organizations…</p> : loadError ? <p className="owner-empty mt-4">Organization directory unavailable.</p> : organizations.length ? (
          <>
            <ul className="mt-3 divide-y divide-slate-100">
              {organizations.map((organization) => (
                <li key={organization.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                  <div>
                    <p className="font-medium">{organization.name}</p>
                    <p className="text-xs text-slate-500">{organization.slug} · Created {dateLabel(organization.createdAt)}</p>
                  </div>
                  <p className="text-xs text-slate-500">{organization._count.memberships} members · {organization._count.projects} projects</p>
                </li>
              ))}
            </ul>
            <PageControls pagination={organizationPagination} onPageChange={setOrganizationPage} />
          </>
        ) : <p className="mt-4 text-sm text-slate-500">{organizationSearch ? "No organizations match this search." : "No organizations yet."}</p>}
      </section>

      <section id="team" className="owner-card min-w-0 p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <ModuleHeading title="Users" Icon={Users} description="Safe account metadata and organization membership counts." />
          <form onSubmit={applyUserSearch} className="flex w-full min-w-0 gap-2 sm:w-auto">
            <label className="sr-only" htmlFor="admin-user-search">Search users</label>
            <input
              id="admin-user-search"
              value={userSearchInput}
              onChange={(event) => setUserSearchInput(event.target.value)}
              maxLength={100}
              placeholder="Search users"
              className="min-w-0 flex-1 rounded border border-slate-300 px-3 py-2 text-sm"
            />
            <button className="rounded border border-slate-300 px-3 py-2 text-xs font-semibold">Search</button>
          </form>
        </div>
        {loading ? <p className="mt-4 text-sm text-slate-500" role="status">Loading users…</p> : loadError ? <p className="owner-empty mt-4">User directory unavailable.</p> : users.length ? (
          <>
            <ul className="mt-3 divide-y divide-slate-100">
              {users.map((user) => (
                <li key={user.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                  <div>
                    <p className="font-medium">{user.name}</p>
                    <p className="break-all text-xs text-slate-500">{user.email} · {user.platformRole.replaceAll("_", " ")}</p>
                  </div>
                  <p className="text-xs text-slate-500">{user._count.memberships} organizations · Joined {dateLabel(user.createdAt)}</p>
                </li>
              ))}
            </ul>
            <PageControls pagination={userPagination} onPageChange={setUserPage} />
          </>
        ) : <p className="mt-4 text-sm text-slate-500">{userSearch ? "No users match this search." : "No users yet."}</p>}
      </section>

      <section id="jobs" className="owner-card min-w-0 p-5 sm:p-6">
        <ModuleHeading title="Queue and outbox" Icon={Activity} description="Background job counts and failed event recovery." />
        {!jobStatus && jobError ? (
          <p className="mt-3 text-sm text-red-700" role="alert">Queue metrics could not be loaded.{" "}
            <button type="button" className="owner-text-link" onClick={onRetryJobs}>Retry queue metrics</button>
          </p>
        ) : null}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Object.entries(jobStatus?.jobs ?? {}).map(([status, count]) => (
            <article key={status} className="rounded-lg border border-slate-200 p-4">
              <p className="text-xs capitalize text-slate-500">{status.replace("-", " ")}</p>
              <p className="mt-1 text-2xl font-bold">{count}</p>
            </article>
          ))}
          {Object.entries(jobStatus?.outbox ?? {}).map(([status, count]) => (
            <article key={`outbox-${status}`} className="rounded-lg border border-slate-200 p-4">
              <p className="text-xs capitalize text-slate-500">Outbox {status}</p>
              <p className="mt-1 text-2xl font-bold">{count}</p>
            </article>
          ))}
        </div>
        <h3 className="mt-6 text-sm font-semibold">Failed outbox events</h3>
        {loading ? <p className="mt-3 text-sm text-slate-500" role="status">Loading failed events…</p> : loadError ? <p className="owner-empty mt-4">Failed events unavailable.</p> : failedEvents.length ? (
          <ul className="mt-2 divide-y divide-slate-100">
            {failedEvents.map((event) => (
              <li key={event.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{event.eventType} · {event.attempts} attempts</p>
                  <p className="mt-1 text-xs text-slate-500">{event.lastError ?? "No error details"} · {dateLabel(event.createdAt)}</p>
                </div>
                <button
                  type="button"
                  disabled={retryingId === event.id}
                  onClick={() => void retryOutboxEvent(event)}
                  className="rounded border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-700 disabled:opacity-60"
                >
                  {retryingId === event.id ? "Retrying…" : "Retry"}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-slate-500">No failed outbox events.</p>
        )}
      </section>
    </main>
  );
}
