import type { ApiErrorBody } from "@/domain/sync/types";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "ApiError";
  }
}

/** fetch itself failed, or the response was not the API (offline, SPA fallback, captive portal). */
export class NetworkError extends Error {
  constructor(message = "network") {
    super(message);
    this.name = "NetworkError";
  }
}

let bearer: string | undefined;
let onUnauthorized: (() => void) | undefined;

/** Reserved for the native wrapper: the session id travels in a header instead of the cookie. */
export function setBearerToken(token: string | undefined): void {
  bearer = token;
}

export function setUnauthorizedHandler(fn: (() => void) | undefined): void {
  onUnauthorized = fn;
}

export function isOffline(err: unknown): boolean {
  return err instanceof NetworkError || (typeof navigator !== "undefined" && navigator.onLine === false);
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  let res: Response;
  try {
    res = await fetch(path, { method, headers, credentials: "same-origin", body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (err) {
    throw new NetworkError(err instanceof Error ? err.message : "network");
  }
  if (res.status === 204) return undefined as T;
  const isJson = (res.headers.get("content-type") ?? "").includes("application/json");
  // A 200 page that is not JSON is the SPA fallback (the API is not there); a failing non-JSON page is a server/proxy error.
  if (!isJson) {
    if (res.ok) throw new NetworkError(`non-json ${res.status}`);
    throw new ApiError(res.status, `http_${res.status}`);
  }
  if (!res.ok) {
    const b = (await res.json().catch(() => ({}))) as Partial<ApiErrorBody>;
    if (res.status === 401) onUnauthorized?.();
    throw new ApiError(res.status, b.error ?? "unknown", b.message);
  }
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  delete: <T>(path: string) => request<T>("DELETE", path),
};
