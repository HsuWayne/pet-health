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

/** fetch with the bearer header and same-origin cookies; a thrown fetch (offline, DNS, CORS) becomes NetworkError. */
async function send(method: string, path: string, headers: Record<string, string>, body?: BodyInit): Promise<Response> {
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  try {
    return await fetch(path, { method, headers, credentials: "same-origin", body });
  } catch (err) {
    throw new NetworkError(err instanceof Error ? err.message : "network");
  }
}

function isJson(res: Response): boolean {
  return (res.headers.get("content-type") ?? "").includes("application/json");
}

/** Non-2xx: a JSON body carries the API error code (401 also signs out); anything else is a server/proxy page. */
async function throwIfFailed(res: Response): Promise<void> {
  if (res.ok) return;
  if (!isJson(res)) throw new ApiError(res.status, `http_${res.status}`);
  const b = (await res.json().catch(() => ({}))) as Partial<ApiErrorBody>;
  if (res.status === 401) onUnauthorized?.();
  throw new ApiError(res.status, b.error ?? "unknown", b.message);
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await send(method, path, headers, body === undefined ? undefined : JSON.stringify(body));
  if (res.status === 204) return undefined as T;
  // A 200 page that is not JSON is the SPA fallback (the API is not there).
  if (res.ok && !isJson(res)) throw new NetworkError(`non-json ${res.status}`);
  await throwIfFailed(res);
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  delete: <T>(path: string) => request<T>("DELETE", path),

  /** Raw upload (photo bytes); the caller sets content-type and the x-photo-* headers. */
  async putBytes<T>(path: string, bytes: ArrayBuffer, headers: Record<string, string>): Promise<T> {
    const res = await send("PUT", path, { accept: "application/json", ...headers }, bytes);
    if (res.ok && !isJson(res)) throw new NetworkError(`non-json ${res.status}`);
    await throwIfFailed(res);
    return (await res.json()) as T;
  },

  /** Raw download (photo bytes); only a 200 image/jpeg counts as success. */
  async getBytes(path: string): Promise<{ bytes: ArrayBuffer; headers: Headers }> {
    const res = await send("GET", path, { accept: "image/jpeg, application/json" });
    if (res.ok && !(res.headers.get("content-type") ?? "").startsWith("image/jpeg")) throw new NetworkError(`non-jpeg ${res.status}`);
    await throwIfFailed(res);
    return { bytes: await res.arrayBuffer(), headers: res.headers };
  },
};
