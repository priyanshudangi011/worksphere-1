import { ArrowDownRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export type OverviewState = "loading" | "error" | "ready";

export function ModuleHeading({ title, Icon, description, actions, id, level = 2 }: {
  title: string; Icon: LucideIcon; description?: string; actions?: ReactNode; id?: string; level?: 2 | 3;
}) {
  const Heading = level === 2 ? "h2" : "h3";
  return <header className="flex flex-wrap items-center justify-between gap-3">
    <div className="flex min-w-0 items-start gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-violet-100/80 text-violet-800">
        <Icon size={19} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <Heading id={id} className="break-words text-base font-semibold tracking-tight sm:text-lg">{title}</Heading>
        {description && <p className="mt-0.5 text-sm text-slate-600">{description}</p>}
      </div>
    </div>
    {actions}
  </header>;
}

const statusTones: Record<string, string> = {
  ACTIVE: "bg-violet-100 text-violet-900", IN_PROGRESS: "bg-violet-100 text-violet-900",
  IN_REVIEW: "bg-blue-100 text-blue-900", COMPLETED: "bg-emerald-100 text-emerald-900",
  DONE: "bg-emerald-100 text-emerald-900", ACCEPTED: "bg-emerald-100 text-emerald-900",
  ENABLED: "bg-emerald-100 text-emerald-900", BLOCKED: "bg-rose-100 text-rose-900",
  FAILED: "bg-rose-100 text-rose-900", ON_HOLD: "bg-amber-100 text-amber-900",
  PENDING: "bg-amber-100 text-amber-900"
};

export function StatusPill({ status }: { status: string }) {
  const text = status.toLowerCase().replaceAll("_", " ");
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusTones[status] ?? "bg-slate-100 text-slate-700"}`}>
    {text.charAt(0).toUpperCase() + text.slice(1)}
  </span>;
}

export function DashboardHeading({ eyebrow, title, description }: { eyebrow: string; title: string; description?: string }) {
  return (
    <header className="rounded-[1.35rem] border border-violet-100 bg-linear-to-br from-white via-white to-violet-100/80 px-5 py-7 sm:px-8 sm:py-9">
      <p className="text-xs font-semibold tracking-wide text-violet-800">{eyebrow}</p>
      <h1 className="mt-2 break-words text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
      {description && <p className="mt-2 text-sm text-slate-600">{description}</p>}
    </header>
  );
}

type Metric = { label: string; value?: number | null; Icon: LucideIcon; tone?: string; scope?: string; loading?: boolean };

export function DashboardMetrics({ label, id, metrics }: { label: string; id?: string; metrics: Metric[] }) {
  return (
    <section id={id} aria-label={label} className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
      {metrics.map(({ label, value, Icon, tone, scope, loading }) => (
        <article key={label} className="owner-card min-w-0 p-4 sm:p-5">
          <span className={`inline-flex rounded-xl p-2.5 ${tone ?? "bg-violet-100 text-violet-700"}`}>
            <Icon size={19} aria-hidden="true" />
          </span>
          <p className="mt-4 text-sm font-medium text-slate-600">{label}</p>
          <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">
            {value ?? <><span aria-hidden="true">—</span><span className="sr-only">{loading ? "Loading" : "Unavailable"}</span></>}
          </p>
          {scope && <p className="mt-1 text-xs text-slate-600">{scope}</p>}
        </article>
      ))}
    </section>
  );
}

export function DashboardPanel({ title, Icon, description, link, children }: {
  title: string; Icon: LucideIcon; description?: string; link?: { href: string; label: string }; children: ReactNode;
}) {
  return (
    <section aria-label={title} className="owner-card min-w-0 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Icon size={19} className="shrink-0 text-violet-700" aria-hidden="true" />
          <h2 className="text-base font-semibold">{title}</h2>
        </div>
        {link && <a className="owner-text-link" href={link.href}>{link.label} <ArrowDownRight size={14} aria-hidden="true" /></a>}
      </div>
      {description && <p className="mt-1.5 text-sm text-slate-600">{description}</p>}
      {children}
    </section>
  );
}

export function DashboardPanelState({ state, name, empty, onRetry, children }: {
  state: OverviewState; name: string; empty: string; onRetry?: () => void; children?: ReactNode;
}) {
  if (state === "loading") return <p role="status" className="owner-empty mt-4">Loading {name}…</p>;
  if (state === "error") return <div className="owner-empty mt-4">
    <p role="alert">Unable to load {name}.</p>
    {onRetry && <button type="button" className="owner-text-link mt-2" onClick={onRetry}>Retry {name}</button>}
  </div>;
  return children ?? <p className="owner-empty mt-4">{empty}</p>;
}
