"use client";

import { Settings2 } from "lucide-react";
import { ModuleHeading } from "./DashboardOverview";
import { useState, type FormEvent } from "react";
import { apiRequest, jsonBody } from "@/lib/api";

type OrganizationSettingsProps = {
  organizationId: string;
  organizationName: string;
};

export function OrganizationSettings({
  organizationId,
  organizationName
}: OrganizationSettingsProps) {
  const [name, setName] = useState(organizationName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function saveOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { organization } = await apiRequest<{ organization: { name: string } }>(
        `/organizations/${encodeURIComponent(organizationId)}`,
        { method: "PATCH", body: jsonBody({ name: name.trim() }) }
      );
      setName(organization.name);
      setNotice("Organization settings saved.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to save organization settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section id="organization-settings" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <ModuleHeading title="Organization settings" Icon={Settings2} description="Update how this organization is named in WorkSphere." />
      <form onSubmit={saveOrganization} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <label htmlFor="organization-name" className="mb-1.5 block text-sm font-medium text-slate-700">
            Organization name
          </label>
          <input
            id="organization-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            minLength={2}
            maxLength={100}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "organization-settings-error" : undefined}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-100"
          />
        </div>
        <button
          type="submit"
          disabled={saving || name.trim().length < 2}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
      </form>
      {error ? <p id="organization-settings-error" className="mt-3 text-sm text-red-700" role="alert">{error}</p> : null}
      {notice ? <p className="mt-3 text-sm text-emerald-700" role="status">{notice}</p> : null}
    </section>
  );
}
