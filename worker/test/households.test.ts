import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

async function json(res: Response) {
  return res.json() as Promise<Record<string, unknown>>;
}

describe("households", () => {
  let t: TestEnv;
  let amy: { Cookie: string };
  let bob: { Cookie: string };
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "amy", name: "Amy" });
    await seedUser(t.db, { id: "bob", name: "Bob" });
    amy = await signedInHeaders(t.db, "amy");
    bob = await signedInHeaders(t.db, "bob");
  });
  afterAll(() => t.dispose());

  it("requires a household for member routes", async () => {
    const res = await t.app.request("/api/households/members", { headers: amy }, t.env);
    expect(res.status).toBe(403);
    expect(await json(res)).toEqual({ error: "no_household" });
  });

  it("creates a household once per user and shows it in /api/me", async () => {
    const res = await t.app.request("/api/households", { method: "POST", headers: { ...amy, "content-type": "application/json" }, body: JSON.stringify({ name: "我們家" }) }, t.env);
    expect(res.status).toBe(201);
    const body = (await json(res)) as { household: { id: string; name: string; icsToken: string; joinedAt: string } };
    expect(body.household.name).toBe("我們家");
    expect(body.household.icsToken).toHaveLength(43);
    const me = (await json(await t.app.request("/api/me", { headers: amy }, t.env))) as { household: { id: string } };
    expect(me.household.id).toBe(body.household.id);
    const again = await t.app.request("/api/households", { method: "POST", headers: { ...amy, "content-type": "application/json" }, body: JSON.stringify({ name: "x" }) }, t.env);
    expect(again.status).toBe(409);
    expect(await json(again)).toEqual({ error: "already_in_household" });
  });

  it("rejects an empty or too long name", async () => {
    for (const name of ["", "   ", "x".repeat(21)]) {
      const res = await t.app.request("/api/households", { method: "POST", headers: { ...bob, "content-type": "application/json" }, body: JSON.stringify({ name }) }, t.env);
      expect(res.status).toBe(400);
    }
  });

  it("lists members with name, email and joinedAt", async () => {
    const res = await t.app.request("/api/households/members", { headers: amy }, t.env);
    expect(res.status).toBe(200);
    const members = (await res.json()) as { id: string; displayName: string; email: string; joinedAt: string }[];
    expect(members).toHaveLength(1);
    expect(members[0]).toMatchObject({ id: "amy", displayName: "Amy", email: "amy@example.com" });
    expect(members[0].joinedAt).toMatch(/^\d{4}-/);
  });

  it("the last member cannot leave, but can delete the household with all its rows", async () => {
    const leave = await t.app.request("/api/households/leave", { method: "POST", headers: amy }, t.env);
    expect(leave.status).toBe(409);
    expect(await json(leave)).toEqual({ error: "last_member" });

    const me = (await json(await t.app.request("/api/me", { headers: amy }, t.env))) as { household: { id: string } };
    const hid = me.household.id;
    await t.db.batch([
      t.db.prepare("INSERT INTO sync_rows (household_id, table_name, id, rev, updated_at, data) VALUES (?, 'pets', 'p1', 1, '2026-09-01T00:00:00.000Z', '{}')").bind(hid),
      t.db.prepare("INSERT INTO sync_unique (household_id, key, table_name, id) VALUES (?, 'k', 'records', 'r1')").bind(hid),
      t.db.prepare("INSERT INTO invites (token, household_id, created_by, expires_at) VALUES ('tok', ?, 'amy', '2099-01-01T00:00:00.000Z')").bind(hid),
    ]);
    const del = await t.app.request("/api/households", { method: "DELETE", headers: amy }, t.env);
    expect(del.status).toBe(204);
    for (const table of ["sync_rows", "sync_unique", "invites", "households"]) {
      const n = await t.db.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>();
      expect(n?.n, table).toBe(0);
    }
    const after = (await json(await t.app.request("/api/me", { headers: amy }, t.env))) as { household: unknown };
    expect(after.household).toBeNull();
  });

  it("a member of a two-person household can leave; delete is refused while others remain", async () => {
    const created = (await json(await t.app.request("/api/households", { method: "POST", headers: { ...amy, "content-type": "application/json" }, body: JSON.stringify({ name: "二人" }) }, t.env))) as { household: { id: string } };
    await t.db.prepare("UPDATE users SET household_id = ?, joined_at = ? WHERE id = 'bob'").bind(created.household.id, "2026-09-02T00:00:00.000Z").run();
    const del = await t.app.request("/api/households", { method: "DELETE", headers: amy }, t.env);
    expect(del.status).toBe(409);
    expect(await json(del)).toEqual({ error: "not_last_member" });
    const leave = await t.app.request("/api/households/leave", { method: "POST", headers: bob }, t.env);
    expect(leave.status).toBe(204);
    const bobMe = (await json(await t.app.request("/api/me", { headers: bob }, t.env))) as { household: unknown };
    expect(bobMe.household).toBeNull();
    const members = (await (await t.app.request("/api/households/members", { headers: amy }, t.env)).json()) as unknown[];
    expect(members).toHaveLength(1);
  });

  it("resets the ics token and reports the new one", async () => {
    const before = (await json(await t.app.request("/api/me", { headers: amy }, t.env))) as { household: { icsToken: string } };
    const res = await t.app.request("/api/households/ics-token/reset", { method: "POST", headers: amy }, t.env);
    expect(res.status).toBe(200);
    const body = (await json(res)) as { icsToken: string };
    expect(body.icsToken).toHaveLength(43);
    expect(body.icsToken).not.toBe(before.household.icsToken);
    const after = (await json(await t.app.request("/api/me", { headers: amy }, t.env))) as { household: { icsToken: string } };
    expect(after.household.icsToken).toBe(body.icsToken);
  });

  it("delete removes the creator's new-mode invites but not invites owned by another household", async () => {
    await t.db.batch([
      t.db.prepare("INSERT INTO invites (token, household_id, created_by, expires_at) VALUES ('other-join', 'other-household', 'amy', '2099-01-01T00:00:00.000Z')"),
      t.db.prepare("INSERT INTO invites (token, household_id, created_by, expires_at) VALUES ('amy-new', NULL, 'amy', '2099-01-01T00:00:00.000Z')"),
    ]);
    const del = await t.app.request("/api/households", { method: "DELETE", headers: amy }, t.env);
    expect(del.status).toBe(204);
    const { results } = await t.db.prepare("SELECT token FROM invites ORDER BY token").all<{ token: string }>();
    expect(results.map((r) => r.token)).toEqual(["other-join"]);
  });

  it("deleting the household marks its photos for the sweep", async () => {
    await seedUser(t.db, { id: "dana" });
    const dana = await signedInHeaders(t.db, "dana");
    await t.app.request("/api/households", { method: "POST", headers: { ...dana, "content-type": "application/json" }, body: JSON.stringify({ name: "D" }) }, t.env);
    const hid = (await t.db.prepare("SELECT household_id FROM users WHERE id = 'dana'").first<{ household_id: string }>())!.household_id;
    await t.db.prepare("INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at) VALUES (?, 'dp1', 1, 1, 1, 'x', 'x')").bind(hid).run();
    expect((await t.app.request("/api/households", { method: "DELETE", headers: dana }, t.env)).status).toBe(204);
    const row = await t.db.prepare("SELECT deleted_at FROM photos WHERE household_id = ? AND id = 'dp1'").bind(hid).first<{ deleted_at: string | null }>();
    expect(row?.deleted_at).toEqual(expect.any(String));
  });
});

describe("household creation policy", () => {
  let t: TestEnv;
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "boss", email: "Boss@Example.com" });
    for (const id of ["g1", "g2", "g3", "g4"]) await seedUser(t.db, { id });
  });
  afterAll(() => t.dispose());

  const headers = (id: string) => signedInHeaders(t.db, id);
  const create = async (id: string) => t.app.request("/api/households", { method: "POST", headers: { ...(await headers(id)), "content-type": "application/json" }, body: JSON.stringify({ name: "家" }) }, t.env);
  const mayCreate = async (id: string) => ((await (await t.app.request("/api/me", { headers: await headers(id) }, t.env)).json()) as { user: { canCreateHousehold: boolean } }).user.canCreateHousehold;

  it("refuses a signed-in user who is not on the list and says so in /api/me", async () => {
    t.env.ADMIN_EMAILS = "boss@example.com";
    expect(await mayCreate("g1")).toBe(false);
    const res = await create("g1");
    expect(res.status).toBe(403);
    expect(await json(res)).toEqual({ error: "invite_required" });
  });

  it("nobody may create while the list is unset, empty or only separators", async () => {
    for (const value of [undefined, "", " , ,"]) {
      t.env.ADMIN_EMAILS = value;
      expect(await mayCreate("g1")).toBe(false);
      expect((await create("g1")).status).toBe(403);
    }
  });

  it("a wildcard mixed with addresses is not a wildcard", async () => {
    t.env.ADMIN_EMAILS = "*,boss@example.com";
    expect(await mayCreate("g1")).toBe(false);
    expect((await create("g1")).status).toBe(403);
  });

  it("matches the list ignoring case, blanks and empty entries", async () => {
    t.env.ADMIN_EMAILS = " someone@example.com, ,BOSS@example.COM ,";
    expect(await mayCreate("boss")).toBe(true);
    expect((await create("boss")).status).toBe(201);
  });

  it("already being in a household still answers 409 first", async () => {
    t.env.ADMIN_EMAILS = "";
    const res = await create("boss");
    expect(res.status).toBe(409);
    expect(await json(res)).toEqual({ error: "already_in_household" });
  });

  it("a new-household invite lets a user who is not on the list create one", async () => {
    t.env.ADMIN_EMAILS = "boss@example.com";
    const invite = await t.app.request("/api/households/invites", { method: "POST", headers: { ...(await headers("boss")), "content-type": "application/json" }, body: JSON.stringify({ mode: "new" }) }, t.env);
    const { token } = (await invite.json()) as { token: string };
    const res = await t.app.request(`/api/invites/${token}/accept`, { method: "POST", headers: { ...(await headers("g2")), "content-type": "application/json" }, body: JSON.stringify({ name: "朋友家" }) }, t.env);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { household: { name: string } }).household.name).toBe("朋友家");
  });

  it("a lone asterisk opens creation to everyone", async () => {
    t.env.ADMIN_EMAILS = " * ";
    expect(await mayCreate("g3")).toBe(true);
    expect((await create("g3")).status).toBe(201);
  });
});
