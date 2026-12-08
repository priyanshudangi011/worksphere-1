"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { apiRequest, ApiRequestError } from "@/lib/api";
import {
  getDashboardRole,
  toDashboardSession,
  type AuthUser,
  type DashboardSession,
  type UserRole
} from "@/lib/auth";

type RoleGuardProps = {
  role: UserRole;
  children: (session: DashboardSession) => ReactNode;
};

export function RoleGuard({ role, children }: RoleGuardProps) {
  const router = useRouter();
  const requestedOrganizationId = useSearchParams().get("organizationId");
  const [session, setSession] = useState<DashboardSession | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest<{ user: AuthUser }>("/auth/me")
      .then(({ user }) => {
        if (!active) {
          return;
        }
        const currentRole = getDashboardRole(user, requestedOrganizationId);
        if (!currentRole) {
          router.replace("/onboarding");
          return;
        }
        const currentSession = toDashboardSession(user, currentRole, requestedOrganizationId);
        if (currentRole !== role || (
          currentSession.organizationId &&
          requestedOrganizationId !== currentSession.organizationId
        )) {
          const organizationQuery = currentSession.organizationId
            ? `?organizationId=${encodeURIComponent(currentSession.organizationId)}`
            : "";
          router.replace(`/dashboard/${currentRole}${organizationQuery}`);
          return;
        }
        setSession(currentSession);
      })
      .catch((requestError: unknown) => {
        if (!active) {
          return;
        }
        if (requestError instanceof ApiRequestError && requestError.status === 401) {
          router.replace("/login");
          return;
        }
        setError(requestError instanceof Error ? requestError.message : "Unable to verify your session.");
      });
    return () => {
      active = false;
    };
  }, [role, router, requestedOrganizationId]);

  if (error) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 px-5">
        <p className="text-sm text-red-700" role="alert">{error}</p>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 px-5">
        <p className="text-sm text-slate-500" role="status">Checking workspace access…</p>
      </main>
    );
  }

  return children(session);
}
