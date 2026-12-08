"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiRequest } from "@/lib/api";
import { roleLabels, type DashboardSession } from "@/lib/auth";

type NavbarProps = {
  session: DashboardSession;
  menuOpen: boolean;
  onMenuClick: () => void;
};

export function Navbar({ session, menuOpen, onMenuClick }: NavbarProps) {
  const router = useRouter();
  const [logoutError, setLogoutError] = useState("");

  async function handleLogout() {
    setLogoutError("");
    try {
      await apiRequest<void>("/auth/logout", { method: "POST" });
      router.replace("/login");
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : "Unable to sign out.");
    }
  }

  function handleOrganizationChange(organizationId: string) {
    const membership = session.organizations.find(
      (item) => item.organization.id === organizationId
    );
    if (!membership) {
      return;
    }
    router.replace(
      `/dashboard/${membership.role}?organizationId=${encodeURIComponent(organizationId)}`
    );
  }

  const initials = session.name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-8">
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-controls="role-navigation"
          aria-expanded={menuOpen}
          onClick={onMenuClick}
          className="grid size-9 place-items-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 lg:hidden"
        >
          <span aria-hidden="true">☰</span>
        </button>
        <div>
          <p className="text-sm font-semibold leading-5">{session.organizationName ?? "WorkSphere"}</p>
          <p className="hidden text-xs text-slate-500 sm:block">{roleLabels[session.role]}</p>
        </div>
        {session.role !== "PLATFORM_ADMIN" && session.organizations.length > 1 ? (
          <label className="sr-only" htmlFor="organization-switcher">Switch organization</label>
        ) : null}
        {session.role !== "PLATFORM_ADMIN" && session.organizations.length > 1 ? (
          <select
            id="organization-switcher"
            value={session.organizationId ?? ""}
            onChange={(event) => handleOrganizationChange(event.target.value)}
            className="max-w-40 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 sm:max-w-56 sm:text-sm"
          >
            {session.organizations.map((membership) => (
              <option key={membership.organization.id} value={membership.organization.id}>
                {membership.organization.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      <div className="flex items-center gap-3 sm:gap-4">
        {logoutError ? <span className="text-xs text-red-700" role="alert">{logoutError}</span> : null}
        <span className="hidden max-w-48 truncate text-sm text-slate-500 sm:inline">{session.email}</span>
        <span
          className="grid size-9 place-items-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700"
          aria-label={`Signed in as ${session.name}`}
          title={session.name}
        >
          {initials || "U"}
        </span>
        <button
          type="button"
          onClick={handleLogout}
          className="rounded-lg px-2.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        >
          Sign out
        </button>
      </div>
    </header>
  );
}
