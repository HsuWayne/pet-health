import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PushResponse, SyncRow } from "../../src/domain/sync/types";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

const JSON_H = { "content-type": "application/json" };
const t1 = "2026-09-24T10:00:00.000Z";
const t2 = "2026-09-24T11:00:00.000Z";

function row(table: SyncRow["table"], id: string, updatedAt: string, extra: Record<string, unknown> = {}, deletedAt?: string): SyncRow {
  return { table, id, updatedAt, deletedAt, data: { id, updatedAt, deletedAt, ...extra } };
}

describe("POST /api/sync/push", () => {
  let t: TestEnv;
  let amy: { Cookie: string };
  let cal: { Cookie: string };
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "amy" });
    await seedUser(t.db, { id: "cal" });
    amy = await signedInHeaders(t.db, "amy");
    cal = await signedInHeaders(t.db, "cal");
    for (const [h, name] of [[amy, "A"], [cal, "C"]] as const) {
      await t.app.request("/api/households", { method: "POST", headers: { ...h, ...JSON_H }, body: JSON.stringify({ name }) }, t.env);
    }
  });
  afterAll(() => t.dispose());

  async function push(rows: SyncRow[], headers = amy): Promise<{ status: number; body: PushResponse }> {
    const res = await t.app.request("/api/sync/push", { method: "POST", headers: { ...headers, ...JSON_H }, body: JSON.stringify({ rows }) }, t.env);
    return { status: res.status, body: (await res.json()) as PushResponse };
  }

  it("needs a household and refuses more than 500 rows or a bad table", async () => {
    await seedUser(t.db, { id: "nohome" });
    const h = await signedInHeaders(t.db, "nohome");
    expect((await t.app.request("/api/sync/push", { method: "POST", headers: { ...h, ...JSON_H }, body: JSON.stringify({ rows: [] }) }, t.env)).status).toBe(403);
    const many = Array.from({ length: 501 }, (_, i) => row("pets", `p${i}`, t1));
    expect((await push(many)).status).toBe(400);
    const bad = await t.app.request("/api/sync/push", { method: "POST", headers: { ...amy, ...JSON_H }, body: JSON.stringify({ rows: [{ table: "users", id: "x", updatedAt: t1, data: {} }] }) }, t.env);
    expect(bad.status).toBe(400);
  });

  it("refuses a row whose updatedAt or deletedAt is not an ISO datetime", async () => {
    expect((await push([row("pets", "pbad", "garbage")])).status).toBe(400);
    expect((await push([row("pets", "pbad", t1, {}, "garbage")])).status).toBe(400);
    expect(await t.db.prepare("SELECT count(*) AS n FROM sync_rows WHERE id = 'pbad'").first<{ n: number }>()).toEqual({ n: 0 });
  });

  it("accepts new rows with consecutive revs inside one batch", async () => {
    const { status, body } = await push([row("pets", "p1", t1, { name: "小黑" }), row("schedules", "s1", t1), row("records", "r1", t1)]);
    expect(status).toBe(200);
    expect(body.accepted.map((a) => a.rev)).toEqual([1, 2, 3]);
    expect(body.replaced).toEqual([]);
    expect(body.deduped).toEqual([]);
    const stored = await t.db.prepare("SELECT data FROM sync_rows WHERE table_name = 'pets' AND id = 'p1'").first<{ data: string }>();
    expect(JSON.parse(stored!.data)).toMatchObject({ name: "小黑" });
  });

  it("newer client wins (write), equal is accepted without a new rev, older is replaced", async () => {
    const newer = await push([row("pets", "p1", t2, { name: "小黑黑" })]);
    expect(newer.body.accepted).toEqual([{ table: "pets", id: "p1", rev: 4 }]);
    const same = await push([row("pets", "p1", t2, { name: "ignored" })]);
    expect(same.body.accepted).toEqual([{ table: "pets", id: "p1", rev: 4 }]);
    const older = await push([row("pets", "p1", t1, { name: "old" })]);
    expect(older.body.accepted).toEqual([]);
    expect(older.body.replaced).toHaveLength(1);
    expect(older.body.replaced[0]).toMatchObject({ table: "pets", id: "p1", rev: 4, updatedAt: t2, data: { name: "小黑黑" } });
  });

  it("dedupes a record whose occurrenceKey another id already holds, and frees the key on soft delete", async () => {
    await push([row("records", "r2", t1, { occurrenceKey: "s1:2026-09-24:08:00" })]);
    const dup = await push([row("records", "r3", t2, { occurrenceKey: "s1:2026-09-24:08:00" })]);
    expect(dup.body.deduped).toEqual([{ table: "records", localId: "r3", serverId: "r2" }]);
    expect(dup.body.accepted).toEqual([]);
    expect(await t.db.prepare("SELECT count(*) AS n FROM sync_rows WHERE id = 'r3'").first<{ n: number }>()).toEqual({ n: 0 });

    await push([row("records", "r2", t2, {}, t2)]);
    expect(await t.db.prepare("SELECT count(*) AS n FROM sync_unique WHERE id = 'r2'").first<{ n: number }>()).toEqual({ n: 0 });
    const again = await push([row("records", "r3", "2026-09-24T12:00:00.000Z", { occurrenceKey: "s1:2026-09-24:08:00" })]);
    expect(again.body.accepted).toHaveLength(1);
  });

  it("lets a row claim a key that another row in the same batch releases", async () => {
    const k = "s9:2026-09-24:08:00";
    await push([row("records", "a1", t1, { occurrenceKey: k })]);
    const res = await push([row("records", "a1", t2, { occurrenceKey: k }, t2), row("records", "b2", t2, { occurrenceKey: k })]);
    expect(res.body.deduped).toEqual([]);
    expect(res.body.accepted.map((a) => a.id)).toEqual(["a1", "b2"]);
    expect(await t.db.prepare("SELECT id FROM sync_unique WHERE key = ?").bind(k).first<{ id: string }>()).toEqual({ id: "b2" });
  });

  it("accepts timestamps with a UTC offset", async () => {
    const { status, body } = await push([row("pets", "poffset", "2026-09-24T18:00:00.000+08:00")]);
    expect(status).toBe(200);
    expect(body.accepted).toHaveLength(1);
  });

  it("keeps rev counters and rows per household", async () => {
    const c = await push([row("pets", "p1", t1, { name: "Cal 的貓" })], cal);
    expect(c.body.accepted).toEqual([{ table: "pets", id: "p1", rev: 1 }]);
    const a = await t.db.prepare("SELECT data FROM sync_rows WHERE household_id = (SELECT household_id FROM users WHERE id = 'amy') AND id = 'p1'").first<{ data: string }>();
    expect(JSON.parse(a!.data).name).toBe("小黑黑");
  });

  it("handles a full page of 500 rows", async () => {
    const rows = Array.from({ length: 500 }, (_, i) => row("records", `bulk${i}`, t1, { occurrenceKey: `k${i}` }));
    const started = Date.now();
    const { status, body } = await push(rows);
    expect(status).toBe(200);
    expect(body.accepted).toHaveLength(500);
    console.info(`push 500 rows took ${Date.now() - started} ms (Miniflare, wall clock)`);
  }, 60_000);
});
