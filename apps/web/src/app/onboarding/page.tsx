"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FormField } from "@/components/FormField";
import { apiRequest, ApiRequestError, jsonBody } from "@/lib/api";
import { getDashboardRole, type AuthUser } from "@/lib/auth";

export default function OnboardingPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [checking, setChecking] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiRequest<{ user: AuthUser }>("/auth/me")
      .then(({ user }) => {
        if (!active) {
          return;
        }
        const role = getDashboardRole(user);
        if (role) {
          router.replace(`/dashboard/${role}`);
        } else {
          setChecking(false);
        }
      })
      .catch((requestError: unknown) => {
        if (!active) {
          return;
        }
        if (requestError instanceof ApiRequestError && requestError.status === 401) {
          router.replace("/login");
          return;
        }
        setError(requestError instanceof Error ? requestError.message : "Unable to verify your account.");
        setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await apiRequest("/organizations", {
        method: "POST",
        body: jsonBody({ name })
      });
      router.replace("/dashboard/ORGANIZATION_OWNER");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to create the organization.");
      setSaving(false);
    }
  }

  if (checking) {
    return (
      <main className="grid min-h-screen place-items-center bg-slate-50 px-5">
        <p className="text-sm text-slate-500" role="status">Preparing your workspace…</p>
      </main>
    );
  }

  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 px-5 py-10">
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-7 shadow-sm sm:p-9">
        <p className="text-sm font-semibold text-indigo-700">One last step</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">Create your organization</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          Your account is ready. Set up an organization to start managing projects and inviting teammates.
        </p>
        <form onSubmit={handleSubmit} className="mt-7 space-y-5">
          <FormField
            id="organization-name"
            name="organizationName"
            label="Organization name"
            autoComplete="organization"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
          {error ? <p className="text-sm text-red-700" role="alert">{error}</p> : null}
          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-lg bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-wait disabled:opacity-70"
          >
            {saving ? "Creating…" : "Create organization"}
          </button>
        </form>
      </section>
    </main>
  );
}
