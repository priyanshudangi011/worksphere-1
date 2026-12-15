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
  const requestKey = JSON.stringify([role, requestedOrganizationId]);
  const [result, setResult] = useState<
    { key: string; session: DashboardSession } | { key: string; error: string } | null
  >(null);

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
        setResult({ key: requestKey, session: currentSession });
      })
      .catch((requestError: unknown) => {
        if (!active) {
          return;
        }
        if (requestError instanceof ApiRequestError && requestError.status === 401) {
          router.replace("/login");
          return;
        }
        setResult({
          key: requestKey,
          error: requestError instanceof Error ? requestError.message : "Unable to verify your session."
        });
      });
    return () => {
      active = false;
    };
  }, [role, router, requestedOrganizationId, requestKey]);

  if (result?.key === requestKey && "error" in result) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 px-5">
        <p className="text-sm text-red-700" role="alert">{result.error}</p>
      </main>
    );
  }

  if (result?.key !== requestKey || !("session" in result)) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 px-5">
        <p className="text-sm text-slate-500" role="status">Checking workspace access…</p>
      </main>
    );
  }

  return children(result.session);
}
