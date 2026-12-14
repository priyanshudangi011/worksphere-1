import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../lib/api";
import type { AnalyticsSummary } from "./DeliveryAnalytics";

type JobResult =
  | { status: "pending" | "failed" | "expired" }
  | { status: "completed"; summary: AnalyticsSummary };

export function QueuedAnalyticsRefresh({ organizationPath, onSummary }: {
  organizationPath: string;
  onSummary: (summary: AnalyticsSummary) => void;
}) {
  const [state, setState] = useState<"idle" | "pending" | "completed" | "error">("idle");
  const active = useRef<AbortController>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function refresh() {
    if (active.current) {
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setState("pending");
    const endpoint = `${organizationPath}/analytics/summary/jobs`;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);
    try {
      const { jobId } = await apiRequest<{ jobId: string }>(endpoint, { method: "POST", signal });
      for (let attempt = 0; attempt < 15; attempt += 1) {
        const { promise, resolve } = Promise.withResolvers<void>();
        const wake = () => resolve();
        const timer = setTimeout(resolve, 1_500);
        signal.addEventListener("abort", wake, { once: true });
        if (!signal.aborted) {
          await promise;
        }
        clearTimeout(timer);
        signal.removeEventListener("abort", wake);
        signal.throwIfAborted();
        const result = await apiRequest<JobResult>(`${endpoint}/${encodeURIComponent(jobId)}`, {
          signal, cache: "no-store"
        });
        if (result.status === "completed") {
          signal.throwIfAborted();
          onSummary(result.summary);
          setState("completed");
          return;
        }
        if (result.status !== "pending") {
          break;
        }
      }
      setState("error");
    } catch {
      if (!controller.signal.aborted) {
        setState("error");
      }
    } finally {
      active.current = null;
    }
  }

  return (
    <div className="mt-3 text-sm">
      <button type="button" disabled={state === "pending"} onClick={() => void refresh()}
        className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium disabled:opacity-50">
        Refresh in background
      </button>
      {state === "pending" && <p role="status">Background analytics is in progress.</p>}
      {state === "completed" && <p role="status">Background analytics updated.</p>}
      {state === "error" && <p role="alert">Background analytics is unavailable. You can still refresh directly.</p>}
    </div>
  );
}
