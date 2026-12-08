const configuredApiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1";
const apiOrigin = new URL(configuredApiUrl).origin;
const apiBaseUrl = `${apiOrigin}/api/v1`;

type ApiErrorPayload = {
  error?: { message?: string };
};

export class ApiRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    credentials: "include",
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
  const response = await fetch(`${apiOrigin}${path}`, {
    method: "PUT",
    credentials: "include",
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

export function getApiUrl(path: string) {
  return path.startsWith("/api/v1/")
    ? `${apiOrigin}${path}`
    : `${apiBaseUrl}${path}`;
}

export function jsonBody(value: unknown) {
  return JSON.stringify(value);
}
