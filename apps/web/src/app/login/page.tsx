"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FormField } from "@/components/FormField";
import { apiRequest, jsonBody } from "@/lib/api";
import { getDashboardRole, type AuthUser } from "@/lib/auth";

export default function LoginPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isRegistering, setIsRegistering] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (isRegistering) {
      if (name.trim().length < 1) {
        setError("Name is required.");
        return;
      }
      if (password.length < 12) {
        setError("Password must be at least 12 characters.");
        return;
      }
      if (password.length > 128) {
        setError("Password must not exceed 128 characters.");
        return;
      }
      if (new TextEncoder().encode(password).length > 72) {
        setError("Password must not exceed 72 UTF-8 bytes.");
        return;
      }
    }

    try {
      await apiRequest<{ user: AuthUser }>(
        isRegistering ? "/auth/register" : "/auth/login",
        {
          method: "POST",
          body: jsonBody({
            ...(isRegistering ? { name: name.trim() } : {}),
            email,
            password
          })
        }
      );
      const { user } = await apiRequest<{ user: AuthUser }>("/auth/me");
      const returnTo = new URLSearchParams(window.location.search).get("next");
      if (returnTo?.startsWith("/accept-invitation?token=")) {
        router.replace(returnTo);
        return;
      }
      const role = getDashboardRole(user);
      router.replace(role ? `/dashboard/${role}` : "/onboarding");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to sign in.");
    }
  }

  return (
    <main className="grid min-h-screen bg-white lg:grid-cols-[1.05fr_0.95fr]">
      <section className="hidden flex-col justify-between bg-indigo-700 px-12 py-10 text-white lg:flex xl:px-20">
        <Link href="/" className="flex items-center gap-3 text-lg font-bold">
          <span className="grid size-10 place-items-center rounded-xl bg-white/15 text-base">W</span>
          WorkSphere
        </Link>
        <div className="max-w-xl py-12">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-indigo-200">Work, in sync</p>
          <h1 className="mt-5 text-4xl font-bold leading-tight tracking-tight xl:text-5xl">
            Your team&apos;s work, all in one place.
          </h1>
          <p className="mt-5 max-w-lg text-base leading-7 text-indigo-100">
            Bring projects, people, and progress together in a workspace built for clear collaboration.
          </p>
          <div className="mt-10 grid grid-cols-3 gap-3">
            {["Projects", "Teamwork", "Progress"].map((item) => (
              <div key={item} className="rounded-xl border border-white/15 bg-white/10 px-4 py-4">
                <span className="block size-2 rounded-full bg-indigo-200" />
                <span className="mt-3 block text-sm font-medium">{item}</span>
              </div>
            ))}
          </div>
        </div>
        <p className="text-xs text-indigo-200">A WorkSphere interface preview</p>
      </section>

      <section className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-md">
          <Link href="/" className="mb-10 flex items-center gap-3 text-lg font-bold lg:hidden">
            <span className="grid size-9 place-items-center rounded-xl bg-indigo-600 text-sm text-white">W</span>
            WorkSphere
          </Link>
          <p className="text-sm font-semibold text-indigo-700">{isRegistering ? "Get started" : "Welcome back"}</p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
            {isRegistering ? "Create your WorkSphere account" : "Sign in to your workspace"}
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Sign in securely to continue to your organization.
          </p>

          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            {isRegistering ? (
              <FormField
                id="name"
                name="name"
                label="Name"
                autoComplete="name"
                placeholder="Your name"
                maxLength={120}
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
              />
            ) : null}
            <FormField
              id="email"
              name="email"
              label="Email address"
              type="email"
              autoComplete="email"
              placeholder="you@company.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
            <FormField
              id="password"
              name="password"
              label="Password"
              type="password"
              autoComplete={isRegistering ? "new-password" : "current-password"}
              placeholder="Enter your password"
              minLength={isRegistering ? 12 : undefined}
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            {error ? (
              <p role="alert" className="rounded-lg bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{error}</p>
            ) : null}
            <button
              type="submit"
              className="w-full rounded-lg bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus:ring-4 focus:ring-indigo-200"
            >
              {isRegistering ? "Create account" : "Sign in"}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-500">
            {isRegistering ? "Already have an account?" : "New to WorkSphere?"}{" "}
            <button
              type="button"
              onClick={() => {
                setError("");
                setIsRegistering((registering) => !registering);
              }}
              className="font-semibold text-indigo-700 hover:text-indigo-900"
            >
              {isRegistering ? "Sign in" : "Create account"}
            </button>
          </p>
        </div>
      </section>
    </main>
  );
}
