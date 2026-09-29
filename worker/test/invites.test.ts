import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

const JSON_H = { "content-type": "application/json" };

describe("invites", () => {
  let t: TestEnv;
  let amy: { Cookie: string };
  let bob: { Cookie: string };
  let cal: { Cookie: string };
  let householdId: string;
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "amy", name: "Amy" });
    await seedUser(t.db, { id: "bob", name: "Bob" });
    await seedUser(t.db, { id: "cal", name: "Cal" });
    amy = await signedInHeaders(t.db, "amy");
    bob = await signedInHeaders(t.db, "bob");
    cal = await signedInHeaders(t.db, "cal");
    const res = await t.app.request("/api/households", { method: "POST", headers: { ...amy, ...JSON_H }, body: JSON.stringify({ name: "我們家" }) }, t.env);
    householdId = ((await res.json()) as { household: { id: string } }).household.id;
  });
  afterAll(() => t.dispose());

  async function invite(mode: string, headers = amy) {
    const res = await t.app.request("/api/households/invites", { method: "POST", headers: { ...headers, ...JSON_H }, body: JSON.stringify({ mode }) }, t.env);
    return { res, body: (await res.json()) as { token: string; url: string; expiresAt: string; error?: string } };
  }

  it("creates a join invite with a 7-day expiry and a public info view", async () => {
    const { res, body } = await invite("join");
    expect(res.status).toBe(201);
    expect(body.url).toBe(`http://localhost:5173/join/${body.token}?openExternalBrowser=1`);
    expect(Date.parse(body.expiresAt) - Date.now()).toBeGreaterThan(6.9 * 24 * 3600 * 1000);
    const info = await t.app.request(`/api/invites/${body.token}`, {}, t.env);
    expect(info.status).toBe(200);
    expect(await info.json()).toEqual({ mode: "join", inviterName: "Amy", householdName: "我們家", status: "valid" });
  });

  it("rejects an unknown mode and needs a household", async () => {
    expect((await invite("x")).res.status).toBe(400);
    expect((await invite("join", bob)).res.status).toBe(403);
  });

  it("lists pending invites and revokes one", async () => {
    const { body } = await invite("new");
    const list = (await (await t.app.request("/api/households/invites", { headers: amy }, t.env)).json()) as { token: string; mode: string }[];
    expect(list.some((i) => i.token === body.token && i.mode === "new")).toBe(true);
    expect((await t.app.request(`/api/households/invites/${body.token}`, { method: "DELETE", headers: amy }, t.env)).status).toBe(204);
    const after = (await (await t.app.request("/api/households/invites", { headers: amy }, t.env)).json()) as { token: string }[];
    expect(after.some((i) => i.token === body.token)).toBe(false);
    expect(((await (await t.app.request(`/api/invites/${body.token}`, {}, t.env)).json()) as { status: string }).status).toBe("revoked");
    expect((await t.app.request(`/api/households/invites/${body.token}`, { method: "DELETE", headers: amy }, t.env)).status).toBe(404);
  });

  it("unknown and expired tokens report their status; accept then fails with 410", async () => {
    expect(((await (await t.app.request("/api/invites/nope", {}, t.env)).json()) as { status: string }).status).toBe("not_found");
    const { body } = await invite("join");
    await t.db.prepare("UPDATE invites SET expires_at = '2000-01-01T00:00:00.000Z' WHERE token = ?").bind(body.token).run();
    expect(((await (await t.app.request(`/api/invites/${body.token}`, {}, t.env)).json()) as { status: string }).status).toBe("expired");
    const acc = await t.app.request(`/api/invites/${body.token}/accept`, { method: "POST", headers: { ...bob, ...JSON_H }, body: "{}" }, t.env);
    expect(acc.status).toBe(410);
    expect(await acc.json()).toEqual({ error: "invite_unusable", status: "expired" });
  });

  it("join mode moves the acceptor into the household; a second accept is 410", async () => {
    const { body } = await invite("join");
    const acc = await t.app.request(`/api/invites/${body.token}/accept`, { method: "POST", headers: { ...bob, ...JSON_H }, body: "{}" }, t.env);
    expect(acc.status).toBe(200);
    expect(((await acc.json()) as { household: { id: string } }).household.id).toBe(householdId);
    const me = (await (await t.app.request("/api/me", { headers: bob }, t.env)).json()) as { household: { id: string } };
    expect(me.household.id).toBe(householdId);
    const twice = await t.app.request(`/api/invites/${body.token}/accept`, { method: "POST", headers: { ...cal, ...JSON_H }, body: "{}" }, t.env);
    expect(twice.status).toBe(410);
    expect(((await (await t.app.request(`/api/invites/${body.token}`, {}, t.env)).json()) as { status: string }).status).toBe("used");
  });

  it("someone already in a household gets 409", async () => {
    const { body } = await invite("join");
    const acc = await t.app.request(`/api/invites/${body.token}/accept`, { method: "POST", headers: { ...bob, ...JSON_H }, body: "{}" }, t.env);
    expect(acc.status).toBe(409);
    expect(await acc.json()).toEqual({ error: "already_in_household" });
  });

  it("new mode needs a name and creates a separate household", async () => {
    const { body } = await invite("new");
    const noName = await t.app.request(`/api/invites/${body.token}/accept`, { method: "POST", headers: { ...cal, ...JSON_H }, body: "{}" }, t.env);
    expect(noName.status).toBe(400);
    const acc = await t.app.request(`/api/invites/${body.token}/accept`, { method: "POST", headers: { ...cal, ...JSON_H }, body: JSON.stringify({ name: "Cal 家" }) }, t.env);
    expect(acc.status).toBe(200);
    const created = ((await acc.json()) as { household: { id: string; name: string } }).household;
    expect(created.name).toBe("Cal 家");
    expect(created.id).not.toBe(householdId);
    const members = (await (await t.app.request("/api/households/members", { headers: cal }, t.env)).json()) as unknown[];
    expect(members).toHaveLength(1);
  });

  it("a leaver's join invite stays with the household, not with the leaver", async () => {
    await seedUser(t.db, { id: "dan", name: "Dan" });
    await seedUser(t.db, { id: "eve", name: "Eve" });
    const dan = await signedInHeaders(t.db, "dan");
    const eve = await signedInHeaders(t.db, "eve");
    await t.app.request("/api/households", { method: "POST", headers: { ...dan, ...JSON_H }, body: JSON.stringify({ name: "Dan 家" }) }, t.env);
    const join = await invite("join", dan);
    await t.app.request(`/api/invites/${join.body.token}/accept`, { method: "POST", headers: { ...eve, ...JSON_H }, body: "{}" }, t.env);
    const { body } = await invite("join", eve);
    expect((await t.app.request("/api/households/leave", { method: "POST", headers: eve }, t.env)).status).toBe(204);
    const list = async (h: { Cookie: string }) => (await (await t.app.request("/api/households/invites", { headers: h }, t.env)).json()) as { token: string }[];
    expect((await list(dan)).some((i) => i.token === body.token)).toBe(true);
    await t.app.request("/api/households", { method: "POST", headers: { ...eve, ...JSON_H }, body: JSON.stringify({ name: "Eve 家" }) }, t.env);
    expect((await list(eve)).some((i) => i.token === body.token)).toBe(false);
    expect((await t.app.request(`/api/households/invites/${body.token}`, { method: "DELETE", headers: eve }, t.env)).status).toBe(404);
    expect((await t.app.request(`/api/households/invites/${body.token}`, { method: "DELETE", headers: dan }, t.env)).status).toBe(204);
  });

  it("accept requires a session", async () => {
    expect((await t.app.request("/api/invites/x/accept", { method: "POST" }, t.env)).status).toBe(401);
  });
});
