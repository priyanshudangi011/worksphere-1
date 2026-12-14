"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiRequest, ApiRequestError, jsonBody } from "@/lib/api";
import type { OrganizationRole } from "@/lib/auth";

type AcceptedInvitation = {
  organization: { id: string; name: string };
  role: OrganizationRole;
};

export default function AcceptInvitationPage() {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-slate-500">Loading invitation…</p>}>
      <AcceptInvitationContent />
    </Suspense>
  );
}

function AcceptInvitationContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [error, setError] = useState("");
  const [accepting, setAccepting] = useState(false);
  const [authenticationRequired, setAuthenticationRequired] = useState(false);
  const signInLink = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (authenticationRequired) {
      signInLink.current?.focus();
    }
  }, [authenticationRequired]);

  async function acceptInvitation() {
    setAccepting(true);
    setError("");
    setAuthenticationRequired(false);
    try {
      const result = await apiRequest<AcceptedInvitation>("/invitations/accept", {
        method: "POST",
        body: jsonBody({ token })
      });
      router.replace(
        `/dashboard/${result.role}?organizationId=${encodeURIComponent(result.organization.id)}`
      );
    } catch (requestError) {
      if (requestError instanceof ApiRequestError && requestError.status === 401) {
        setAuthenticationRequired(true);
      } else {
        setError(requestError instanceof Error ? requestError.message : "Unable to accept invitation.");
      }
      setAccepting(false);
    }
  }

  const signInUrl = `/login?next=${encodeURIComponent(`/accept-invitation?token=${token}`)}`;
  const visibleError = error || (!token ? "Invitation token is missing." : "");

  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 px-5 py-10">
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-7 shadow-sm sm:p-9">
        <p className="text-sm font-semibold text-indigo-700">WorkSphere invitation</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">Join an organization</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          Sign in with the email address that received this invitation to join the workspace.
        </p>
        {visibleError ? <p className="mt-6 text-sm text-red-700" role="alert">{visibleError}</p> : null}
        {authenticationRequired ? (
          <Link
            ref={signInLink}
            href={signInUrl}
            onNavigate={() => setAuthenticationRequired(false)}
            className="mt-6 inline-flex rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Sign in to accept
          </Link>
        ) : null}
        {token && !error ? (
          <button
            type="button"
            disabled={accepting}
            onClick={acceptInvitation}
            className="mt-6 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-70"
          >
            {accepting ? "Accepting…" : "Accept invitation"}
          </button>
        ) : null}
        <p className="mt-5 text-xs text-slate-500">
          Invitation access is checked by the API; the invited role determines your permissions.
        </p>
      </section>
    </main>
  );
}
