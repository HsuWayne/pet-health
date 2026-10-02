import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestEnv, sessionCookieFrom, type TestEnv } from "./harness";
import { safeReturnPath } from "../auth/google";

function idToken(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "RS256" })}.${b64(payload)}.sig`;
}

function googleOk(payload: Record<string, unknown>) {
  return vi.fn(async () => new Response(JSON.stringify({ id_token: idToken(payload) }), { status: 200, headers: { "content-type": "application/json" } }));
}

const validPayload = { iss: "https://accounts.google.com", aud: "test-client-id", exp: Math.floor(Date.now() / 1000) + 3600, sub: "g-123", email: "amy@gmail.com", email_verified: true, name: "Amy" };

describe("google login", () => {
  let t: TestEnv;
  beforeAll(async () => {
    t = await createTestEnv();
  });
  afterAll(() => t.dispose());
  afterEach(() => vi.unstubAllGlobals());

  it("start redirects to Google with a state cookie and a validated return path", async () => {
    const res = await t.app.request("/api/auth/google/start?return=/join/abc", {}, t.env);
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.origin).toBe("https://accounts.google.com");
    expect(loc.searchParams.get("client_id")).toBe("test-client-id");
    expect(loc.searchParams.get("redirect_uri")).toBe("http://localhost:5173/api/auth/google/callback");
    expect(loc.searchParams.get("scope")).toBe("openid email profile");
    const state = loc.searchParams.get("state")!;
    // Hono percent-encodes cookie values on write and decodes them in getCookie.
    expect(decodeURIComponent(res.headers.get("set-cookie")!)).toContain(`oauth_state=${state}|/join/abc`);
  });

  it("safeReturnPath falls back to / for anything not a same-origin path", () => {
    expect(safeReturnPath("/more/account")).toBe("/more/account");
    expect(safeReturnPath("//evil.com")).toBe("/");
    expect(safeReturnPath("https://evil.com")).toBe("/");
    expect(safeReturnPath(undefined)).toBe("/");
    expect(safeReturnPath("/x?a=1&b=2")).toBe("/x?a=1&b=2");
    expect(safeReturnPath("/x<script>")).toBe("/");
  });

  it("callback with a wrong state redirects to the account page with login=error", async () => {
    const res = await t.app.request("/api/auth/google/callback?code=c&state=other", { headers: { Cookie: "oauth_state=right|/" } }, t.env);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("http://localhost:5173/more/account?login=error");
  });

  it("callback creates the user, a session cookie, and returns to the requested path", async () => {
    vi.stubGlobal("fetch", googleOk(validPayload));
    const res = await t.app.request("/api/auth/google/callback?code=c&state=s1", { headers: { Cookie: "oauth_state=s1|/join/abc" } }, t.env);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("http://localhost:5173/join/abc?login=ok");
    const cookie = sessionCookieFrom(res);
    expect(res.headers.get("set-cookie")).toMatch(/oauth_state=;.*Max-Age=0/);
    const me = await t.app.request("/api/me", { headers: { Cookie: `session=${cookie}` } }, t.env);
    expect(await me.json()).toMatchObject({ user: { email: "amy@gmail.com", displayName: "Amy" }, household: null });
  });

  it("the same google sub logs into the same user and refreshes name/email", async () => {
    vi.stubGlobal("fetch", googleOk({ ...validPayload, name: "Amy L", email: "amy2@gmail.com" }));
    const res = await t.app.request("/api/auth/google/callback?code=c&state=s2", { headers: { Cookie: "oauth_state=s2|/" } }, t.env);
    const me = await t.app.request("/api/me", { headers: { Cookie: `session=${sessionCookieFrom(res)}` } }, t.env);
    const body = (await me.json()) as { user: { id: string; displayName: string; email: string } };
    expect(body.user).toMatchObject({ displayName: "Amy L", email: "amy2@gmail.com" });
    const n = await t.db.prepare("SELECT count(*) AS n FROM users").first<{ n: number }>();
    expect(n?.n).toBe(1);
  });

  it("rejects an id token with the wrong audience or an expired one", async () => {
    for (const bad of [{ ...validPayload, aud: "other" }, { ...validPayload, exp: 1 }, { ...validPayload, iss: "https://evil" }]) {
      vi.stubGlobal("fetch", googleOk(bad));
      const res = await t.app.request("/api/auth/google/callback?code=c&state=s3", { headers: { Cookie: "oauth_state=s3|/" } }, t.env);
      expect(res.headers.get("location")).toBe("http://localhost:5173/more/account?login=error");
    }
  });

  it("rejects an id token whose email is not verified, and creates no user", async () => {
    const { email_verified: _dropped, ...withoutClaim } = validPayload;
    const before = (await t.db.prepare("SELECT count(*) AS n FROM users").first<{ n: number }>())!.n;
    for (const bad of [{ ...validPayload, sub: "g-unverified", email_verified: false }, { ...withoutClaim, sub: "g-noclaim" }]) {
      vi.stubGlobal("fetch", googleOk(bad));
      const res = await t.app.request("/api/auth/google/callback?code=c&state=s3b", { headers: { Cookie: "oauth_state=s3b|/" } }, t.env);
      expect(res.headers.get("location")).toBe("http://localhost:5173/more/account?login=error");
      expect(res.headers.get("set-cookie")).not.toMatch(/session=[^;]+;/);
    }
    expect((await t.db.prepare("SELECT count(*) AS n FROM users").first<{ n: number }>())!.n).toBe(before);
  });

  it("a failed token exchange also lands on login=error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 400 })));
    const res = await t.app.request("/api/auth/google/callback?code=c&state=s4", { headers: { Cookie: "oauth_state=s4|/" } }, t.env);
    expect(res.headers.get("location")).toBe("http://localhost:5173/more/account?login=error");
  });

  it("a network failure on the token exchange lands on login=error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("network"); }));
    const res = await t.app.request("/api/auth/google/callback?code=c&state=s5", { headers: { Cookie: "oauth_state=s5|/" } }, t.env);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("http://localhost:5173/more/account?login=error");
  });

  it("keeps a non-ASCII display name intact", async () => {
    // Buffer encodes the fake id_token payload as UTF-8, like Google does.
    vi.stubGlobal("fetch", googleOk({ ...validPayload, sub: "g-456", email: "wang@gmail.com", name: "王小明" }));
    const res = await t.app.request("/api/auth/google/callback?code=c&state=s6", { headers: { Cookie: "oauth_state=s6|/" } }, t.env);
    const me = await t.app.request("/api/me", { headers: { Cookie: `session=${sessionCookieFrom(res)}` } }, t.env);
    expect(await me.json()).toMatchObject({ user: { displayName: "王小明" } });
  });
});
