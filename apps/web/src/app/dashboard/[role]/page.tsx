import { Suspense } from "react";
import { notFound } from "next/navigation";
import { DashboardShell } from "@/components/DashboardShell";
import { isUserRole } from "@/lib/auth";

type DashboardPageProps = {
  params: Promise<{ role: string }>;
};

export default function DashboardPage({ params }: DashboardPageProps) {
  return (
    <Suspense
      fallback={
        <main className="grid min-h-screen place-items-center bg-slate-50 px-5">
          <p className="text-sm text-slate-500" role="status">Loading dashboard…</p>
        </main>
      }
    >
      <DashboardRoute params={params} />
    </Suspense>
  );
}

async function DashboardRoute({ params }: DashboardPageProps) {
  const { role: roleParam } = await params;
  if (!isUserRole(roleParam)) {
    notFound();
  }

  const role = roleParam;
  return <DashboardShell role={role} />;
}
