"use client";

import Link from "next/link";
import { Activity, Bell, Building2, CalendarDays, ListChecks, ServerCog, ShieldCheck, ChartNoAxesCombined, ClipboardList, FolderKanban, LayoutDashboard, Mail, Settings2, Users, Workflow } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent, type MouseEvent } from "react";
import { roleLabels, type UserRole } from "@/lib/auth";
import { useDashboardSection } from "@/lib/dashboard-section";

const sectionIcons = {
  overview: LayoutDashboard, projects: FolderKanban, tasks: ClipboardList, reports: ChartNoAxesCombined,
  activity: Activity, members: Users, team: Users, invitations: Mail, notifications: Bell,
  organizations: Building2, calendar: CalendarDays, milestones: ListChecks, jobs: ServerCog, "audit-logs": ShieldCheck,
  workflows: Workflow, "organization-settings": Settings2
};

type SidebarLink = {
  label: string;
  target: string;
};

export const linksByRole: Record<UserRole, SidebarLink[]> = {
  PLATFORM_ADMIN: [
    { label: "Overview", target: "overview" },
    { label: "Organizations", target: "organizations" },
    { label: "Users", target: "team" },
    { label: "Platform reports", target: "reports" },
    { label: "Queue & outbox", target: "jobs" }
  ],
  ORGANIZATION_OWNER: [
    { label: "Overview", target: "overview" },
    { label: "Projects", target: "projects" },
    { label: "Tasks", target: "tasks" },
    { label: "Milestones", target: "milestones" },
    { label: "Analytics", target: "reports" },
    { label: "Activity", target: "activity" },
    { label: "Organization members", target: "members" },
    { label: "Teams", target: "team" },
    { label: "Invitations", target: "invitations" },
    { label: "Notifications", target: "notifications" },
    { label: "Workflows", target: "workflows" },
    { label: "Organization settings", target: "organization-settings" }
  ],
  PROJECT_MANAGER: [
    { label: "Overview", target: "overview" },
    { label: "Projects", target: "projects" },
    { label: "Milestones", target: "milestones" },
    { label: "Tasks", target: "tasks" },
    { label: "Team progress", target: "team" },
    { label: "Analytics", target: "reports" },
    { label: "Notifications", target: "notifications" },
    { label: "Workflows", target: "workflows" }
  ],
  TEAM_MEMBER: [
    { label: "Overview", target: "overview" },
    { label: "Projects", target: "projects" },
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
  onClose: (target?: HTMLElement) => void;
  workspacePicker?: React.ReactNode;
};

export function RoleSidebar({ role, organizationId, open, onClose, workspacePicker }: RoleSidebarProps) {
  const section = useDashboardSection();
  const owner = role === "ORGANIZATION_OWNER";
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) {
      closeButton.current?.focus();
    }
  }, [open]);
  const dashboardPath = `/dashboard/${role}${
    organizationId ? `?organizationId=${encodeURIComponent(organizationId)}` : ""
  }`;

  function handleNavigationKey(event: KeyboardEvent<HTMLElement>) {
    if (!open) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab") {
      return;
    }
    const links = event.currentTarget.querySelectorAll<HTMLAnchorElement>("a[href]");
    const first = closeButton.current;
    const last = links[links.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  function followSection(event: MouseEvent<HTMLAnchorElement>, sectionId: string) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const target = document.getElementById(sectionId);
    if (owner && section !== sectionId) {
      event.preventDefault();
      window.location.hash = sectionId;
      if (open) {
        onClose();
      }
      return;
    }
    if (!target) {
      if (open) {
        onClose();
      }
      return;
    }
    event.preventDefault();
    target.tabIndex = -1;
    if (section !== sectionId) {
      window.history.pushState(null, "", `#${sectionId}`);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    }
    if (open) {
      onClose(target);
    } else {
      target.focus();
    }
    target.scrollIntoView();
  }

  return (
    <>
      {open ? (
        <button
          type="button"
          className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => onClose()}
        />
      ) : null}
      <aside
        id="role-navigation"
        role={open ? "dialog" : undefined}
        aria-modal={open || undefined}
        aria-label={open ? "Workspace navigation menu" : undefined}
        onKeyDown={handleNavigationKey}
        className={`workspace-rail fixed inset-y-0 left-0 z-40 flex w-64 flex-col overflow-y-auto border-r border-indigo-950 px-5 py-6 text-white transition-transform lg:visible lg:translate-x-0 ${
          open ? "visible translate-x-0" : "invisible -translate-x-full"
        }`}
      >
        {open && (
          <button ref={closeButton} type="button" className="mb-4 self-start rounded-md border border-white/30 px-2 py-1 text-sm lg:hidden"
            onClick={() => onClose()}>
            Close navigation menu
          </button>
        )}
        <Link href={dashboardPath} className="flex items-center gap-3 text-lg font-bold tracking-tight"
          onClick={event => followSection(event, "overview")}>
          <span className={`grid size-9 place-items-center rounded-xl text-sm text-white bg-violet-700 shadow-sm`}>W</span>
          WorkSphere
        </Link>
        <div className="mt-7 rounded-xl border border-white/10 bg-white/5 px-3 py-3">
          <p className="text-xs font-medium text-indigo-200">Current role</p>
          <p className="mt-1 text-sm font-semibold text-white">{roleLabels[role]}</p>
          {workspacePicker}
        </div>
        <nav aria-label={`${roleLabels[role]} navigation`} className="mt-7 space-y-1">
          {linksByRole[role].map((link) => {
            const href = `${dashboardPath}#${link.target}`;
            const active = section === link.target;
            const Icon = sectionIcons[link.target as keyof typeof sectionIcons];
            return (
              <a
                key={link.target}
                href={href}
                aria-current={active ? "location" : undefined}
                onClick={event => followSection(event, link.target)}
                className={`rounded-lg px-3 py-2.5 text-sm font-medium flex items-center gap-3 ${
                  active ? "bg-violet-600 text-white" : "text-indigo-100 hover:bg-white/10 hover:text-white"
                }`}
              >
                {Icon && <Icon size={17} className={active ? "text-white" : "text-indigo-200"} aria-hidden="true" />}
                {link.label}
              </a>
            );
          })}
        </nav>
      </aside>
    </>
  );
}
