"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Navbar, OrganizationPicker } from "@/components/Navbar";
import { RoleGuard } from "@/components/RoleGuard";
import { RoleSidebar } from "@/components/RoleSidebar";
import { WorkspaceDashboard } from "@/components/WorkspaceDashboard";
import type { DashboardSession, UserRole } from "@/lib/auth";

type DashboardShellProps = {
  role: UserRole;
};

const desktopBreakpoint = "(min-width: 1024px)";

function subscribeDesktop(listener: () => void) {
  const media = window.matchMedia(desktopBreakpoint);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

function isDesktop() {
  return window.matchMedia(desktopBreakpoint).matches;
}

function WorkspaceQueries({ session, ...navbarProps }: { session: DashboardSession } &
  Pick<ComponentProps<typeof Navbar>, "menuOpen" | "menuButton" | "onMenuClick" | "showOrganizationPicker">) {
  const [queryClient] = useState(() => new QueryClient());
  const [unread, setUnread] = useState<number | undefined>();

  return (
    <QueryClientProvider client={queryClient}>
      <Navbar session={session} unread={unread} {...navbarProps} />
      <WorkspaceDashboard session={session} onUnreadChange={setUnread} />
    </QueryClientProvider>
  );
}

export function DashboardShell({ role }: DashboardShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const desktopMode = useSyncExternalStore(subscribeDesktop, isDesktop, () => false);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const desktop = window.matchMedia(desktopBreakpoint);
    const closeOnDesktop = () => {
      if (desktop.matches) {
        setMenuOpen(false);
      }
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  function closeMenu(target?: HTMLElement) {
    setMenuOpen(false);
    window.requestAnimationFrame(() => (target ?? menuButton.current)?.focus());
  }

  return (
    <RoleGuard role={role}>
      {(session) => (
        <div className="owner-dashboard min-h-screen">
          <RoleSidebar
            role={role}
            organizationId={session.organizationId}
            open={menuOpen}
            onClose={closeMenu}
            workspacePicker={desktopMode && <OrganizationPicker session={session} className="mt-3" />}
          />
          <div className="lg:pl-64" inert={menuOpen}>
            <WorkspaceQueries
              key={JSON.stringify([session.userId, session.organizationId, session.role])}
              session={session}
              menuOpen={menuOpen}
              menuButton={menuButton}
              showOrganizationPicker={!desktopMode}
              onMenuClick={() => setMenuOpen(true)}
            />
          </div>
        </div>
      )}
    </RoleGuard>
  );
}
