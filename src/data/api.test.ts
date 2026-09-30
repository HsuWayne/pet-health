import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, NetworkError, setBearerToken, setUnauthorizedHandler } from "@/data/api";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("api", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setBearerToken(undefined);
    setUnauthorizedHandler(undefined);
  });

  it("gets JSON with same-origin credentials", async () => {
    const fetchMock = vi.fn(async () => json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await api.get<{ ok: boolean }>("/api/health")).toEqual({ ok: true });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.credentials).toBe("same-origin");
    expect(init.method).toBe("GET");
  });

  it("posts a JSON body and returns undefined on 204", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await api.post("/api/auth/logout")).toBeUndefined();
    const fetchMock2 = vi.fn(async () => json({ id: "h1" }));
    vi.stubGlobal("fetch", fetchMock2);
    await api.post("/api/households", { name: "家" });
    const [, init] = fetchMock2.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.body).toBe(JSON.stringify({ name: "家" }));
    expect((init.headers as Record<string, string>)["content-type"]).toBe("application/json");
  });

  it("throws ApiError with the server code and calls the 401 handler", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "unauthorized" }, 401)));
    await expect(api.get("/api/me")).rejects.toMatchObject({ status: 401, code: "unauthorized" });
    expect(handler).toHaveBeenCalledOnce();
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "no_household", message: "x" }, 403)));
    const err = await api.get("/api/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("no_household");
  });

  it("a non-JSON 200 (SPA fallback) and fetch failures are NetworkError", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } })));
    await expect(api.get("/api/me")).rejects.toBeInstanceOf(NetworkError);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(api.get("/api/me")).rejects.toBeInstanceOf(NetworkError);
  });

  it("a non-JSON error page (proxy 502) is an ApiError with an http_ code", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>Bad Gateway</html>", { status: 502, headers: { "content-type": "text/html" } })));
    const err = await api.get("/api/me").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 502, code: "http_502" });
  });

  it("sends the bearer token when one is set", async () => {
    const fetchMock = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", fetchMock);
    setBearerToken("tok");
    await api.get("/api/me");
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });

  it("putBytes sends raw bytes with the given headers and returns JSON", async () => {
    const fetchMock = vi.fn(async () => json({ bytesUsed: 4 }));
    vi.stubGlobal("fetch", fetchMock);
    const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
    expect(await api.putBytes("/api/photos/x", bytes, { "content-type": "image/jpeg", "x-photo-width": "1" })).toEqual({ bytesUsed: 4 });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe("PUT");
    expect(init.body).toBe(bytes);
    expect(init.credentials).toBe("same-origin");
    expect((init.headers as Record<string, string>)["x-photo-width"]).toBe("1");
  });

  it("putBytes maps errors like request(): JSON code, non-JSON page, SPA fallback", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "quota_exceeded" }, 413)));
    await expect(api.putBytes("/api/photos/x", new ArrayBuffer(1), {})).rejects.toMatchObject({ status: 413, code: "quota_exceeded" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad gateway", { status: 502, headers: { "content-type": "text/html" } })));
    await expect(api.putBytes("/api/photos/x", new ArrayBuffer(1), {})).rejects.toMatchObject({ status: 502, code: "http_502" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } })));
    await expect(api.putBytes("/api/photos/x", new ArrayBuffer(1), {})).rejects.toBeInstanceOf(NetworkError);
  });

  it("getBytes returns the body and headers of a JPEG response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([9, 9]), { status: 200, headers: { "content-type": "image/jpeg", "x-photo-width": "12" } })));
    const { bytes, headers } = await api.getBytes("/api/photos/x");
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array([9, 9]));
    expect(headers.get("x-photo-width")).toBe("12");
  });

  it("getBytes: JSON 404 is ApiError, a 200 that is not a JPEG is NetworkError, a failed fetch is NetworkError, 401 calls the handler", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "not_found" }, 404)));
    await expect(api.getBytes("/api/photos/x")).rejects.toMatchObject({ status: 404, code: "not_found" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } })));
    await expect(api.getBytes("/api/photos/x")).rejects.toBeInstanceOf(NetworkError);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(api.getBytes("/api/photos/x")).rejects.toBeInstanceOf(NetworkError);
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "unauthorized" }, 401)));
    await expect(api.getBytes("/api/photos/x")).rejects.toMatchObject({ status: 401 });
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
