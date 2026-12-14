const apiBaseUrl = "/api/v1";
const sessionChanges = new Set(["/api/v1/auth/login", "/api/v1/auth/register", "/api/v1/auth/logout"]);
const sessionRevisionKey = "worksphere-session-revision";
let sessionRevision = "";
let sessionQueue: Promise<unknown> = Promise.resolve();
let refreshInFlight: Promise<boolean> | undefined;

type ApiErrorPayload = {
  error?: { message?: string };
};

export class ApiRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function currentSessionRevision() {
  try {
    return globalThis.localStorage?.getItem(sessionRevisionKey) ?? sessionRevision;
  } catch {
    return sessionRevision;
  }
}

function markSessionChange() {
  sessionRevision = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  try {
    globalThis.localStorage?.setItem(sessionRevisionKey, sessionRevision);
  } catch {
    // The in-memory revision still protects requests within this tab.
  }
}

function serializeSession<T>(operation: () => Promise<T>) {
  const result = sessionQueue.then(async () => {
    const locks = globalThis.navigator?.locks;
    return locks ? await locks.request("worksphere-session", operation) : await operation();
  });
  sessionQueue = result.catch(() => {});
  return result;
}

function refreshSession(revision: string) {
  refreshInFlight ??= serializeSession(async () => {
    if (revision !== currentSessionRevision()) {
      return false;
    }
    // Another tab may already have refreshed while this tab waited for the lock.
    const current = await fetch(`${apiBaseUrl}/auth/me`, { credentials: "include", cache: "no-store" });
    if (current.ok) {
      return true;
    }
    if (current.status !== 401) {
      throw new ApiRequestError("Unable to check the current session.", current.status);
    }
    const refreshed = await fetch(`${apiBaseUrl}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      cache: "no-store"
    });
    if (!refreshed.ok && refreshed.status !== 401) {
      throw new ApiRequestError("Unable to refresh the session.", refreshed.status);
    }
    return refreshed.ok;
  }).finally(() => { refreshInFlight = undefined; });
  return refreshInFlight;
}

async function authenticatedFetch(path: string, init: RequestInit) {
  const options: RequestInit = { ...init, credentials: "include" };
  if (sessionChanges.has(path)) {
    return serializeSession(() => {
      markSessionChange();
      return fetch(path, options);
    });
  }

  const revision = currentSessionRevision();
  const response = await fetch(path, options);
  if (response.status === 401 && path !== `${apiBaseUrl}/auth/refresh` &&
    !new Headers(options.headers).has("Authorization") &&
    revision === currentSessionRevision() && await refreshSession(revision)) {
    return serializeSession(() => revision === currentSessionRevision() ? fetch(path, options) : Promise.resolve(response));
  }
  return response;
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await authenticatedFetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers
    }
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const body: unknown = await response.json();
  if (!response.ok) {
    const message =
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof (body as ApiErrorPayload).error?.message === "string"
        ? (body as ApiErrorPayload).error!.message!
        : `Request failed with status ${response.status}.`;
    throw new ApiRequestError(message, response.status);
  }
  return body as T;
}

export async function uploadFile(path: string, file: File) {
  const response = await authenticatedFetch(path, {
    method: "PUT",
    headers: { "Content-Type": file.type },
    body: file
  });
  if (response.status === 204) {
    return;
  }
  const body: unknown = await response.json();
  const message =
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof (body as ApiErrorPayload).error?.message === "string"
      ? (body as ApiErrorPayload).error!.message!
      : `Upload failed with status ${response.status}.`;
  throw new ApiRequestError(message, response.status);
}

export async function downloadFile(path: string, name: string) {
  const response = await authenticatedFetch(getApiUrl(path), { cache: "no-store" });
  if (!response.ok) {
    throw new ApiRequestError("Unable to download the attachment.", response.status);
  }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function getApiUrl(path: string) {
  return path.startsWith("/api/v1/")
    ? path
    : `${apiBaseUrl}${path}`;
}

export function jsonBody(value: unknown) {
  return JSON.stringify(value);
}
