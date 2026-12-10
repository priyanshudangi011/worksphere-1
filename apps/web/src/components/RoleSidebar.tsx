"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { roleLabels, type UserRole } from "@/lib/auth";

type SidebarLink = {
  label: string;
  target: string;
};

const linksByRole: Record<UserRole, SidebarLink[]> = {
  PLATFORM_ADMIN: [
    { label: "Overview", target: "overview" },
    { label: "Organizations", target: "organizations" },
    { label: "Users", target: "team" },
    { label: "Platform reports", target: "reports" },
    { label: "Queue & outbox", target: "jobs" }
  ],
  ORGANIZATION_OWNER: [
    { label: "Overview", target: "overview" },
    { label: "Organization settings", target: "organization-settings" },
    { label: "Projects", target: "projects" },
    { label: "Organization members", target: "members" },
    { label: "Teams", target: "team" },
    { label: "Invitations", target: "invitations" },
    { label: "Analytics", target: "reports" },
    { label: "Workflows", target: "workflows" }
  ],
  PROJECT_MANAGER: [
    { label: "Overview", target: "overview" },
    { label: "Projects", target: "projects" },
    { label: "Milestones", target: "milestones" },
    { label: "Tasks", target: "tasks" },
    { label: "Team progress", target: "team" },
    { label: "Workflows", target: "workflows" }
  ],
  TEAM_MEMBER: [
    { label: "Overview", target: "overview" },
    { label: "My tasks", target: "tasks" },
    { label: "Calendar", target: "calendar" },
    { label: "Notifications", target: "notifications" }
  ],
  AUDITOR: [
    { label: "Overview", target: "overview" },
    { label: "Activity timeline", target: "activity" },
    { label: "Audit logs", target: "audit-logs" },
    { label: "Reports", target: "reports" }
  ]
};

type RoleSidebarProps = {
  role: UserRole;
  organizationId?: string;
  open: boolean;
  onClose: () => void;
};

export function RoleSidebar({ role, organizationId, open, onClose }: RoleSidebarProps) {
  const pathname = usePathname();
  const dashboardPath = `/dashboard/${role}${
    organizationId ? `?organizationId=${encodeURIComponent(organizationId)}` : ""
  }`;

  return (
    <>
      {open ? (
        <button
          type="button"
          className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden"
          aria-label="Dismiss navigation backdrop"
          onClick={onClose}
        />
      ) : null}
      <aside
        id="role-navigation"
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white px-5 py-6 transition-transform lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <Link href={dashboardPath} className="flex items-center gap-3 text-lg font-bold tracking-tight" onClick={onClose}>
          <span className="grid size-9 place-items-center rounded-xl bg-indigo-600 text-sm text-white">W</span>
          WorkSphere
        </Link>
        <div className="mt-9 rounded-xl bg-slate-50 px-3 py-3">
          <p className="text-xs font-medium text-slate-500">Current role</p>
          <p className="mt-1 text-sm font-semibold text-slate-800">{roleLabels[role]}</p>
        </div>
        <nav aria-label={`${roleLabels[role]} navigation`} className="mt-8 space-y-1">
          <p className="mb-3 px-3 text-xs font-semibold uppercase tracking-wider text-slate-400">Workspace</p>
          {linksByRole[role].map((link, index) => {
            const href = `${dashboardPath}#${link.target}`;
            const active = pathname === dashboardPath && index === 0;
            return (
              <a
                key={link.target}
                href={href}
                aria-current={active ? "page" : undefined}
                onClick={onClose}
                className={`block rounded-lg px-3 py-2.5 text-sm font-medium ${
                  active ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                {link.label}
              </a>
            );
          })}
        </nav>
        <div className="mt-auto rounded-xl border border-slate-200 p-4">
          <p className="text-sm font-semibold">Live workspace</p>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            Dashboard data is loaded from WorkSphere services, and changes are saved through the API.
          </p>
        </div>
      </aside>
    </>
  );
}
