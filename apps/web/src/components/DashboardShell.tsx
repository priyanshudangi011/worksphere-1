"use client";

import { useState } from "react";
import { Navbar } from "@/components/Navbar";
import { RoleGuard } from "@/components/RoleGuard";
import { RoleSidebar } from "@/components/RoleSidebar";
import { WorkspaceDashboard } from "@/components/WorkspaceDashboard";
import type { UserRole } from "@/lib/auth";

type DashboardShellProps = {
  role: UserRole;
};

export function DashboardShell({ role }: DashboardShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <RoleGuard role={role}>
      {(session) => (
        <div className="min-h-screen bg-slate-50 text-slate-900">
          <RoleSidebar
            role={role}
            organizationId={session.organizationId}
            open={menuOpen}
            onClose={() => setMenuOpen(false)}
          />
          <div className="lg:pl-64">
            <Navbar session={session} menuOpen={menuOpen} onMenuClick={() => setMenuOpen((open) => !open)} />
            <WorkspaceDashboard session={session} />
          </div>
        </div>
      )}
    </RoleGuard>
  );
}
