import { afterEach, expect, it, vi } from "vitest";
import { ApiRequestError, apiRequest } from "./api";

afterEach(() => vi.unstubAllGlobals());

function unauthorized() {
  return Response.json({ error: { message: "Authentication required." } }, { status: 401 });
}

it("shares one refresh across concurrent expired requests and retries each once", async () => {
  let refreshed = false;
  const fetchMock = vi.fn(async (path: string) => {
    if (path === "/api/v1/auth/refresh") {
      refreshed = true;
      return new Response(null, { status: 204 });
    }
    return refreshed ? Response.json({ path }) : unauthorized();
  });
  vi.stubGlobal("fetch", fetchMock);

  await expect(Promise.all([apiRequest("/organizations"), apiRequest("/notifications")])).resolves.toEqual([
    { path: "/api/v1/organizations" },
    { path: "/api/v1/notifications" }
  ]);
  const paths = fetchMock.mock.calls.map(([path]) => path);
  expect(paths.filter((path) => path === "/api/v1/auth/refresh")).toHaveLength(1);
  expect(paths.filter((path) => path === "/api/v1/organizations")).toHaveLength(2);
  expect(paths.filter((path) => path === "/api/v1/notifications")).toHaveLength(2);
});

it("does not replay a protected mutation when refresh is rejected", async () => {
  const fetchMock = vi.fn(async () => unauthorized());
  vi.stubGlobal("fetch", fetchMock);
  await expect(apiRequest("/organizations", { method: "POST" }))
    .rejects.toMatchObject({ status: 401 } satisfies Partial<ApiRequestError>);
  expect(fetchMock.mock.calls).toHaveLength(3);
  expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/v1/organizations", expect.anything());
  expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/v1/auth/refresh", expect.anything());
});

it("reuses a session refreshed by another tab while waiting for the browser lock", async () => {
  const lockRequest = vi.fn(async (_name: string, operation: () => Promise<unknown>) => operation());
  vi.stubGlobal("navigator", { locks: { request: lockRequest } });
  const fetchMock = vi.fn(async (path: string) => Response.json({ path })).mockResolvedValueOnce(unauthorized());
  vi.stubGlobal("fetch", fetchMock);

  await expect(apiRequest("/organizations")).resolves.toEqual({ path: "/api/v1/organizations" });
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
    "/api/v1/organizations", "/api/v1/auth/me", "/api/v1/organizations"
  ]);
  expect(lockRequest).toHaveBeenCalledWith("worksphere-session", expect.any(Function));
});

it("returns invalid login directly without rotating an unrelated session", async () => {
  const fetchMock = vi.fn(async () => unauthorized());
  vi.stubGlobal("fetch", fetchMock);
  await expect(apiRequest("/auth/login", { method: "POST" })).rejects.toMatchObject({ status: 401 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
