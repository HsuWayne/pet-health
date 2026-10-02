import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSession } from "../auth/session";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

const JSON_H = { "content-type": "application/json" };

describe("account: sign out everywhere and delete", () => {
  let t: TestEnv;
  beforeAll(async () => {
    t = await createTestEnv();
  });
  afterAll(() => t.dispose());

  const count = async (sql: string, ...binds: unknown[]) => (await t.db.prepare(`SELECT count(*) AS n FROM ${sql}`).bind(...binds).first<{ n: number }>())!.n;
  const me = (headers: { Cookie: string }) => t.app.request("/api/me", { headers }, t.env);
  const passkey = (user: string) => t.db.prepare("INSERT INTO passkeys (credential_id, user_id, public_key, counter, label, created_at) VALUES (?, ?, 'k', 0, 'Mac', '2026-10-01T00:00:00.000Z')").bind(`pk-${user}`, user).run();

  /** Seeds a user who creates a household, then fills it with one row of every kind. */
  async function householdOf(user: string): Promise<{ headers: { Cookie: string }; hid: string }> {
    await seedUser(t.db, { id: user });
    const headers = await signedInHeaders(t.db, user);
    const res = await t.app.request("/api/households", { method: "POST", headers: { ...headers, ...JSON_H }, body: JSON.stringify({ name: user }) }, t.env);
    const hid = ((await res.json()) as { household: { id: string } }).household.id;
    await t.db.batch([
      t.db.prepare("INSERT INTO sync_rows (household_id, table_name, id, rev, updated_at, data) VALUES (?, 'pets', 'p1', 1, '2026-09-01T00:00:00.000Z', '{}')").bind(hid),
      t.db.prepare("INSERT INTO sync_unique (household_id, key, table_name, id) VALUES (?, 'k', 'records', 'r1')").bind(hid),
      t.db.prepare("INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at) VALUES (?, 'ph1', 1, 1, 1, 'x', 'x')").bind(hid),
      t.db.prepare("INSERT INTO invites (token, household_id, created_by, expires_at) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z')").bind(`join-${user}`, hid, user),
      t.db.prepare("INSERT INTO invites (token, household_id, created_by, expires_at) VALUES (?, NULL, ?, '2099-01-01T00:00:00.000Z')").bind(`new-${user}`, user),
    ]);
    return { headers, hid };
  }

  it("both account routes need a session", async () => {
    expect((await t.app.request("/api/auth/logout-all", { method: "POST" }, t.env)).status).toBe(401);
    expect((await t.app.request("/api/me", { method: "DELETE" }, t.env)).status).toBe(401);
  });

  it("logout-all ends every session of this user, clears the cookie and leaves passkeys and other users alone", async () => {
    await seedUser(t.db, { id: "amy" });
    await seedUser(t.db, { id: "bob" });
    await passkey("amy");
    const phone = { Cookie: `session=${await createSession(t.db, "amy")}` };
    const desktop = { Cookie: `session=${await createSession(t.db, "amy")}` };
    const bob = await signedInHeaders(t.db, "bob");
    const res = await t.app.request("/api/auth/logout-all", { method: "POST", headers: desktop }, t.env);
    expect(res.status).toBe(204);
    expect(res.headers.get("set-cookie")).toMatch(/session=;.*Max-Age=0/);
    expect((await me(phone)).status).toBe(401);
    expect((await me(desktop)).status).toBe(401);
    expect((await me(bob)).status).toBe(200);
    expect(await count("passkeys WHERE user_id = 'amy'")).toBe(1);
  });

  it("deletes a user without a household together with passkeys, sessions and challenges", async () => {
    await seedUser(t.db, { id: "carl" });
    await passkey("carl");
    await t.db.prepare("INSERT INTO webauthn_challenges (id, challenge, user_id, expires_at) VALUES ('ch-carl', 'c', 'carl', '2099-01-01T00:00:00.000Z')").run();
    const other = { Cookie: `session=${await createSession(t.db, "carl")}` };
    const carl = await signedInHeaders(t.db, "carl");
    const res = await t.app.request("/api/me", { method: "DELETE", headers: carl }, t.env);
    expect(res.status).toBe(204);
    expect(res.headers.get("set-cookie")).toMatch(/session=;.*Max-Age=0/);
    for (const where of ["users WHERE id = 'carl'", "users WHERE google_sub = 'sub-carl'", "passkeys WHERE user_id = 'carl'", "sessions WHERE user_id = 'carl'", "webauthn_challenges WHERE user_id = 'carl'"]) {
      expect(await count(where), where).toBe(0);
    }
    expect((await me(other)).status).toBe(401);
    expect(await count("users WHERE id = 'bob'")).toBe(1);
  });

  it("the last member's account takes the household, its rows and invites, and marks its photos", async () => {
    const dana = await householdOf("dana");
    const erin = await householdOf("erin");
    expect((await t.app.request("/api/me", { method: "DELETE", headers: dana.headers }, t.env)).status).toBe(204);
    for (const where of ["households WHERE id = ?", "sync_rows WHERE household_id = ?", "sync_unique WHERE household_id = ?", "invites WHERE household_id = ?"]) {
      expect(await count(where, dana.hid), where).toBe(0);
    }
    expect(await count("invites WHERE created_by = 'dana'")).toBe(0);
    expect(await count("users WHERE id = 'dana'")).toBe(0);
    expect(await count("photos WHERE household_id = ? AND deleted_at IS NOT NULL", dana.hid)).toBe(1);

    // Another household is untouched.
    for (const where of ["households WHERE id = ?", "sync_rows WHERE household_id = ?", "sync_unique WHERE household_id = ?", "photos WHERE household_id = ? AND deleted_at IS NULL"]) {
      expect(await count(where, erin.hid), where).toBe(1);
    }
    expect(await count("invites WHERE created_by = 'erin'")).toBe(2);
    expect((await me(erin.headers)).status).toBe(200);
  });

  it("with other members left, only the user and the user's own invites go", async () => {
    const fay = await householdOf("fay");
    await seedUser(t.db, { id: "gus", householdId: fay.hid });
    const gus = await signedInHeaders(t.db, "gus");
    await t.db.prepare("INSERT INTO invites (token, household_id, created_by, expires_at) VALUES ('join-gus', ?, 'gus', '2099-01-01T00:00:00.000Z')").bind(fay.hid).run();

    expect((await t.app.request("/api/me", { method: "DELETE", headers: fay.headers }, t.env)).status).toBe(204);
    expect(await count("users WHERE id = 'fay'")).toBe(0);
    for (const where of ["households WHERE id = ?", "sync_rows WHERE household_id = ?", "sync_unique WHERE household_id = ?", "photos WHERE household_id = ? AND deleted_at IS NULL"]) {
      expect(await count(where, fay.hid), where).toBe(1);
    }
    const { results } = await t.db.prepare("SELECT token FROM invites WHERE household_id = ? OR created_by = 'fay'").bind(fay.hid).all<{ token: string }>();
    expect(results.map((r) => r.token)).toEqual(["join-gus"]);
    const account = (await (await me(gus)).json()) as { household: { id: string } };
    expect(account.household.id).toBe(fay.hid);
    const members = (await (await t.app.request("/api/households/members", { headers: gus }, t.env)).json()) as { id: string }[];
    expect(members.map((m) => m.id)).toEqual(["gus"]);
  });

  it("DELETE /api/households keeps its behaviour on the shared statements", async () => {
    const hal = await householdOf("hal");
    await seedUser(t.db, { id: "ivy", householdId: hal.hid });
    const refused = await t.app.request("/api/households", { method: "DELETE", headers: hal.headers }, t.env);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "not_last_member" });
    expect(await count("sync_rows WHERE household_id = ?", hal.hid)).toBe(1);

    await t.db.prepare("UPDATE users SET household_id = NULL, joined_at = NULL WHERE id = 'ivy'").run();
    expect((await t.app.request("/api/households", { method: "DELETE", headers: hal.headers }, t.env)).status).toBe(204);
    expect(await count("households WHERE id = ?", hal.hid)).toBe(0);
    expect(await count("sync_rows WHERE household_id = ?", hal.hid)).toBe(0);
    expect(await count("photos WHERE household_id = ? AND deleted_at IS NOT NULL", hal.hid)).toBe(1);
    expect(await count("invites WHERE created_by = 'hal'")).toBe(0);
    const account = (await (await me(hal.headers)).json()) as { household: unknown };
    expect(account.household).toBeNull();
  });
});
