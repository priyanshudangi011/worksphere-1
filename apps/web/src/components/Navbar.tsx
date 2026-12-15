"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, type RefObject } from "react";
import { Bell, ChevronDown, LogOut, Menu, Search, Settings2 } from "lucide-react";
import { apiRequest } from "@/lib/api";
import { roleLabels, type DashboardSession } from "@/lib/auth";
import { focusDashboardSection, useDashboardSection } from "@/lib/dashboard-section";
import { linksByRole } from "./RoleSidebar";

type NavbarProps = {
  session: DashboardSession;
  menuOpen: boolean;
  menuButton: RefObject<HTMLButtonElement | null>;
  showOrganizationPicker: boolean;
  unread?: number;
  onMenuClick: () => void;
};

export function Navbar({ session, menuOpen, menuButton, showOrganizationPicker, unread, onMenuClick }: NavbarProps) {
  const router = useRouter();
  const [logoutError, setLogoutError] = useState("");
  const profile = useRef<HTMLDetailsElement>(null);
  const profileTrigger = useRef<HTMLElement>(null);
  const canSwitch = session.role !== "PLATFORM_ADMIN" && session.organizations.length > 1;
  const section = useDashboardSection();
  const pageTitle = linksByRole[session.role].find(link => link.target === section)?.label ?? "Overview";
  const owner = session.role === "ORGANIZATION_OWNER";

  async function handleLogout() {
    setLogoutError("");
    try {
      await apiRequest<void>("/auth/logout", { method: "POST" });
      router.replace("/login");
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : "Unable to sign out.");
    }
  }

  const initials = session.name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-2 border-b border-violet-100 bg-white/95 px-4 backdrop-blur sm:px-8">
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        <button
          ref={menuButton}
          type="button"
          aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-controls="role-navigation"
          aria-expanded={menuOpen}
          onClick={onMenuClick}
          className="grid size-9 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 lg:hidden"
        >
          <Menu size={19} aria-hidden="true" />
        </button>
        <div className={canSwitch ? "hidden min-w-0 sm:block" : "min-w-0"}>
          <p className="truncate text-sm font-semibold leading-5">{pageTitle}</p>
          <p className="hidden text-xs text-slate-500 sm:block">{session.organizationName ?? roleLabels[session.role]}</p>
        </div>
        {showOrganizationPicker && <OrganizationPicker session={session} />}
      </div>
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
        <WorkspaceSearch role={session.role} />
        {logoutError ? <span className="text-xs text-red-700" role="alert">{logoutError}</span> : null}
        {session.role !== "PLATFORM_ADMIN" && (
            <a href="#notifications" aria-label={unread ? `Notifications, ${unread} unread in the latest 50` : "Notifications"}
              className="relative grid size-9 place-items-center rounded-lg text-slate-700 hover:bg-violet-50">
              <Bell size={19} aria-hidden="true" />
              {!!unread && <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-2 rounded-full bg-violet-600 ring-2 ring-white" />}
            </a>
        )}
            <details ref={profile} className="relative" onKeyDown={(event) => {
              if (event.key === "Escape" && profile.current?.open) {
                event.preventDefault();
                profile.current.open = false;
                profileTrigger.current?.focus();
              }
            }}>
              <summary ref={profileTrigger} aria-label={`Account options for ${session.name}`}
                className="flex cursor-pointer list-none items-center gap-1 rounded-lg p-1 hover:bg-violet-50 [&::-webkit-details-marker]:hidden">
                <span className="grid size-8 place-items-center rounded-full bg-violet-100 text-xs font-semibold text-violet-800">{initials || "U"}</span>
                <ChevronDown size={13} className="hidden text-slate-500 sm:block" aria-hidden="true" />
              </summary>
              <div className="absolute right-0 mt-2 w-60 rounded-xl border border-violet-100 bg-white p-3 shadow-lg">
                <p className="truncate text-sm font-semibold">{session.name}</p>
                <p className="truncate text-xs text-slate-600">{session.email}</p>
                {owner && <a href="#organization-settings" className="mt-3 flex items-center gap-2 rounded-lg p-2 text-sm text-slate-700 hover:bg-violet-50"
                  onClick={() => { if (profile.current) profile.current.open = false; }}>
                  <Settings2 size={15} aria-hidden="true" /> Organization settings
                </a>}
              </div>
            </details>
        <button
          type="button"
          onClick={handleLogout}
          className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium text-slate-600 hover:bg-violet-50 hover:text-violet-900"
        >
          <LogOut size={16} aria-hidden="true" /><span className="sr-only sm:not-sr-only">Sign out</span>
        </button>
      </div>
    </header>
  );
}

export function OrganizationPicker({ session, className }: { session: DashboardSession; className?: string }) {
  const router = useRouter();
  const id = useId();
  if (session.role === "PLATFORM_ADMIN" || session.organizations.length < 2) {
    return null;
  }
  return (
    <div className={`min-w-0 ${className ?? ""}`}>
      <label className="sr-only" htmlFor={id}>Switch organization</label>
      <select id={id} value={session.organizationId ?? ""}
        className="w-full max-w-36 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800 sm:max-w-56"
        onChange={(event) => {
          const membership = session.organizations.find(item => item.organization.id === event.target.value);
          if (membership) {
            router.replace(`/dashboard/${membership.role}?organizationId=${encodeURIComponent(membership.organization.id)}`);
          }
        }}>
        {session.organizations.map(({ organization }) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
      </select>
    </div>
  );
}

function WorkspaceSearch({ role }: { role: DashboardSession["role"] }) {
  const inputId = useId();
  const details = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const matches = linksByRole[role].filter(link => link.label.toLowerCase().includes(query.trim().toLowerCase()));

  function follow(target: string) {
    if (details.current) details.current.open = false;
    if (window.location.hash === `#${target}`) {
      focusDashboardSection(target);
    } else {
      window.location.hash = target;
    }
  }

  return (
    <details ref={details} onToggle={event => { if (event.currentTarget.open) input.current?.focus(); }}
      onKeyDown={event => {
        if (event.key === "Escape" && details.current?.open) {
          event.preventDefault();
          details.current.open = false;
          trigger.current?.focus();
        }
      }}>
      <summary ref={trigger} aria-label="Search workspace sections"
        className="flex size-9 cursor-pointer list-none items-center justify-center gap-2 rounded-lg text-slate-700 hover:bg-violet-50 [&::-webkit-details-marker]:hidden lg:w-auto lg:border lg:border-slate-200 lg:px-3">
        <Search size={17} aria-hidden="true" /><span className="hidden text-sm lg:inline">Search sections</span>
      </summary>
      <div className="absolute inset-x-4 top-[calc(100%+0.5rem)] rounded-xl border border-slate-200 bg-white p-3 shadow-lg sm:left-auto sm:w-80">
        <form role="search" onSubmit={event => {
          event.preventDefault();
          if (matches.length) follow(matches[0].target);
        }}>
          <label htmlFor={inputId} className="sr-only">Find a section</label>
          <input ref={input} id={inputId} type="search" value={query} placeholder="Find a section"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            onChange={event => setQuery(event.target.value)} />
        </form>
        {matches.length ? <ul className="mt-2 max-h-64 overflow-auto">
          {matches.map(link => <li key={link.target}>
            <a href={`#${link.target}`} className="block rounded-md px-3 py-2 text-sm hover:bg-violet-50"
              onClick={event => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                follow(link.target);
              }}>{link.label}</a>
          </li>)}
        </ul> : <p role="status" className="mt-3 px-2 text-sm text-slate-600">No matching sections.</p>}
      </div>
    </details>
  );
}
