import { apiRequest, ApiRequestError } from "./api";

export type WorkspaceChange = { projects: boolean; tasks: boolean };

export function subscribeToWorkspace(organizationPath: string, onChange: (change: WorkspaceChange) => void) {
  const abort = new AbortController();
  let source: EventSource | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retryDelay = 1_000;

  function connect() {
    if (abort.signal.aborted) {
      return;
    }
    const stream = new EventSource(`/api/v1${organizationPath}/events`);
    source = stream;
    let lastEventId: string | undefined;
    stream.addEventListener("workspace-changed", (event: MessageEvent<string>) => {
      if (abort.signal.aborted || source !== stream) {
        return;
      }
      try {
        const change: Partial<WorkspaceChange> | null = JSON.parse(event.data);
        if (typeof change?.projects === "boolean" && typeof change.tasks === "boolean") {
          if (event.lastEventId && event.lastEventId === lastEventId) {
            return;
          }
          lastEventId = event.lastEventId;
          retryDelay = 1_000;
          onChange({ projects: change.projects, tasks: change.tasks });
        }
      } catch {
        // Ignore a malformed invalidation. The next connection supplies a fresh baseline.
      }
    });
    stream.onerror = () => {
      if (abort.signal.aborted || source !== stream) {
        return;
      }
      source = undefined;
      stream.close();
      timer = setTimeout(async () => {
        try {
          // EventSource cannot refresh a cookie session itself.
          await apiRequest("/auth/me", { signal: abort.signal, cache: "no-store" });
        } catch (error) {
          if (error instanceof ApiRequestError && error.status === 401) {
            return;
          }
        }
        connect();
      }, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 15_000);
    };
  }

  connect();
  return () => {
    abort.abort();
    clearTimeout(timer);
    source?.close();
  };
}
