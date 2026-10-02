import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, type TestEnv } from "./harness";

const LIMIT = 3;

describe("auth rate limit", () => {
  let t: TestEnv;
  beforeAll(async () => {
    t = await createTestEnv({ authLimit: LIMIT });
  });
  afterAll(() => t.dispose());

  const from = (ip: string) => ({ "CF-Connecting-IP": ip });
  const logout = (headers: Record<string, string>) => t.app.request("/api/auth/logout", { method: "POST", headers }, t.env);

  it("answers 429 once one address passes the limit within the period", async () => {
    for (let i = 0; i < LIMIT; i++) expect((await logout(from("198.51.100.1"))).status).toBe(401);
    const res = await logout(from("198.51.100.1"));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "rate_limited" });
  });

  it("counts each address separately", async () => {
    expect((await logout(from("198.51.100.2"))).status).toBe(401);
  });

  it("redirects the Google start route to the account page instead of answering JSON", async () => {
    const start = () => t.app.request("/api/auth/google/start", { headers: from("198.51.100.3") }, t.env);
    for (let i = 0; i < LIMIT; i++) {
      const ok = await start();
      expect(ok.status).toBe(302);
      expect(ok.headers.get("location")).toContain("accounts.google.com");
    }
    const limited = await start();
    expect(limited.status).toBe(302);
    expect(limited.headers.get("location")).toBe("http://localhost:5173/more/account?login=rate");
  });

  it("redirects the Google callback as well, since the browser lands on it", async () => {
    const callback = () => t.app.request("/api/auth/google/callback", { headers: from("198.51.100.5") }, t.env);
    for (let i = 0; i < LIMIT; i++) {
      const ok = await callback();
      expect(ok.status).toBe(302);
      expect(ok.headers.get("location")).toBe("http://localhost:5173/more/account?login=error"); // no code or state
    }
    const limited = await callback();
    expect(limited.status).toBe(302);
    expect(limited.headers.get("location")).toBe("http://localhost:5173/more/account?login=rate");
  });

  it("covers the invite routes", async () => {
    const info = () => t.app.request("/api/invites/nope", { headers: from("198.51.100.4") }, t.env);
    for (let i = 0; i < LIMIT; i++) expect((await info()).status).toBe(200);
    expect((await info()).status).toBe(429);
  });

  it("shares one fallback key between requests without the address header", async () => {
    for (let i = 0; i < LIMIT; i++) expect((await logout({})).status).toBe(401);
    expect((await logout({})).status).toBe(429);
  });

  it("leaves other routes alone", async () => {
    for (let i = 0; i < LIMIT + 2; i++) {
      expect((await t.app.request("/api/me", { headers: from("198.51.100.1") }, t.env)).status).toBe(401);
      expect((await t.app.request("/api/health", { headers: from("198.51.100.1") }, t.env)).status).toBe(200);
    }
  });
});
