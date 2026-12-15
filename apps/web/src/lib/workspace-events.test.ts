import { afterEach, expect, it, vi } from "vitest";
import { apiRequest } from "./api";
import { subscribeToWorkspace } from "./workspace-events";

vi.mock("./api", async importOriginal => ({
  ...await importOriginal<typeof import("./api")>(),
  apiRequest: vi.fn()
}));

class FakeSource {
  static instances: FakeSource[] = [];
  listener?: (event: MessageEvent<string>) => void;
  onerror?: () => void;
  close = vi.fn();

  constructor(readonly url: string) {
    FakeSource.instances.push(this);
  }

  addEventListener(_name: string, listener: (event: MessageEvent<string>) => void) {
    this.listener = listener;
  }

  emit(lastEventId: string, data: string) {
    this.listener?.(new MessageEvent("workspace-changed", { lastEventId, data }));
  }
}

afterEach(() => {
  FakeSource.instances = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("deduplicates messages and ignores callbacks after cleanup", () => {
  vi.stubGlobal("EventSource", FakeSource);
  const change = vi.fn();
  const dispose = subscribeToWorkspace("/organizations/org-1", change);
  const [source] = FakeSource.instances;
  expect(source.url).toBe("/api/v1/organizations/org-1/events");
  source.emit("bad", "{");
  source.emit("1/2", '{"projects":false,"tasks":true}');
  source.emit("1/2", '{"projects":false,"tasks":true}');
  dispose();
  source.emit("1/3", '{"projects":false,"tasks":true}');
  expect(change.mock.calls).toEqual([[{ projects: false, tasks: true }]]);
  expect(source.close).toHaveBeenCalledOnce();
});

it("reconnects through the session-aware API and accepts a fresh baseline", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("EventSource", FakeSource);
  vi.mocked(apiRequest).mockResolvedValue({});
  const change = vi.fn();
  const dispose = subscribeToWorkspace("/organizations/org-1", change);
  FakeSource.instances[0].emit("1/2", '{"projects":true,"tasks":true}');
  FakeSource.instances[0].onerror?.();
  await vi.advanceTimersByTimeAsync(1_000);
  FakeSource.instances[1].emit("1/2", '{"projects":true,"tasks":true}');
  expect(apiRequest).toHaveBeenCalledWith("/auth/me", expect.objectContaining({ cache: "no-store" }));
  expect(change).toHaveBeenCalledTimes(2);
  FakeSource.instances[1].onerror?.();
  dispose();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(FakeSource.instances).toHaveLength(2);
});
