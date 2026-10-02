import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, seedUser, sessionCookieFrom, type TestEnv } from "./harness";
import { createSession } from "../auth/session";

describe("sessions", () => {
  let t: TestEnv;
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "u1", email: "a@example.com", name: "Amy" });
  });
  afterAll(() => t.dispose());

  it("rejects a missing or unknown session", async () => {
    expect((await t.app.request("/api/me", {}, t.env)).status).toBe(401);
    const res = await t.app.request("/api/me", { headers: { Cookie: "session=nope" } }, t.env);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });

  it("accepts the cookie and the Bearer header alike", async () => {
    const id = await createSession(t.db, "u1");
    const viaCookie = await t.app.request("/api/me", { headers: { Cookie: `session=${id}` } }, t.env);
    expect(viaCookie.status).toBe(200);
    expect(await viaCookie.json()).toEqual({ user: { id: "u1", email: "a@example.com", displayName: "Amy", canCreateHousehold: true }, household: null });
    const viaBearer = await t.app.request("/api/me", { headers: { Authorization: `Bearer ${id}` } }, t.env);
    expect(viaBearer.status).toBe(200);
  });

  it("expires after 30 days and slides while used", async () => {
    const id = await createSession(t.db, "u1");
    await t.db.prepare("UPDATE sessions SET expires_at = ? WHERE id = ?").bind("2000-01-01T00:00:00.000Z", id).run();
    expect((await t.app.request("/api/me", { headers: { Cookie: `session=${id}` } }, t.env)).status).toBe(401);
    expect(await t.db.prepare("SELECT count(*) AS n FROM sessions WHERE id = ?").bind(id).first<{ n: number }>()).toEqual({ n: 0 });

    const fresh = await createSession(t.db, "u1");
    const before = await t.db.prepare("SELECT last_seen_at FROM sessions WHERE id = ?").bind(fresh).first<{ last_seen_at: string }>();
    await new Promise((r) => setTimeout(r, 5));
    await t.app.request("/api/me", { headers: { Cookie: `session=${fresh}` } }, t.env);
    const after = await t.db.prepare("SELECT last_seen_at FROM sessions WHERE id = ?").bind(fresh).first<{ last_seen_at: string }>();
    expect(after!.last_seen_at > before!.last_seen_at).toBe(true);
  });

  it("logout deletes only this session and clears the cookie", async () => {
    const a = await createSession(t.db, "u1");
    const b = await createSession(t.db, "u1");
    const res = await t.app.request("/api/auth/logout", { method: "POST", headers: { Cookie: `session=${a}` } }, t.env);
    expect(res.status).toBe(204);
    expect(res.headers.get("set-cookie")).toMatch(/session=;.*Max-Age=0/);
    expect((await t.app.request("/api/me", { headers: { Cookie: `session=${a}` } }, t.env)).status).toBe(401);
    expect((await t.app.request("/api/me", { headers: { Cookie: `session=${b}` } }, t.env)).status).toBe(200);
  });

  it("sessionCookieFrom reads what setSessionCookie writes", () => {
    const res = new Response(null, { headers: { "set-cookie": "session=abc; Path=/; HttpOnly" } });
    expect(sessionCookieFrom(res)).toBe("abc");
  });
});
