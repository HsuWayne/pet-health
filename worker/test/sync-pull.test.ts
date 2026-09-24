import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PullResponse, SyncRow } from "../../src/domain/sync/types";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

const JSON_H = { "content-type": "application/json" };
const t1 = "2026-09-24T10:00:00.000Z";

describe("GET /api/sync/pull", () => {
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
    const rows: SyncRow[] = Array.from({ length: 7 }, (_, i) => ({ table: "records", id: `r${i}`, updatedAt: t1, data: { id: `r${i}`, n: i } }));
    rows.push({ table: "pets", id: "gone", updatedAt: t1, deletedAt: t1, data: { id: "gone", deletedAt: t1 } });
    await t.app.request("/api/sync/push", { method: "POST", headers: { ...amy, ...JSON_H }, body: JSON.stringify({ rows }) }, t.env);
    await t.app.request("/api/sync/push", { method: "POST", headers: { ...cal, ...JSON_H }, body: JSON.stringify({ rows: [{ table: "pets", id: "calpet", updatedAt: t1, data: { id: "calpet" } }] }) }, t.env);
  });
  afterAll(() => t.dispose());

  async function pull(q: string, headers = amy): Promise<{ status: number; body: PullResponse }> {
    const res = await t.app.request(`/api/sync/pull${q}`, { headers }, t.env);
    return { status: res.status, body: (await res.json()) as PullResponse };
  }

  it("pages in rev order with nextCursor and done", async () => {
    const p1 = await pull("?since=0&limit=3");
    expect(p1.status).toBe(200);
    expect(p1.body.rows.map((r) => r.rev)).toEqual([1, 2, 3]);
    expect(p1.body).toMatchObject({ nextCursor: 3, done: false });
    const p2 = await pull(`?since=${p1.body.nextCursor}&limit=3`);
    expect(p2.body.rows.map((r) => r.rev)).toEqual([4, 5, 6]);
    const p3 = await pull(`?since=${p2.body.nextCursor}&limit=3`);
    expect(p3.body.rows.map((r) => r.rev)).toEqual([7, 8]);
    expect(p3.body).toMatchObject({ nextCursor: 8, done: true });
    const p4 = await pull("?since=8");
    expect(p4.body).toEqual({ rows: [], nextCursor: 8, done: true });
  });

  it("includes soft-deleted rows with deletedAt and parses data", async () => {
    const all = await pull("?since=0");
    const gone = all.body.rows.find((r) => r.id === "gone")!;
    expect(gone).toMatchObject({ table: "pets", deletedAt: t1, data: { id: "gone" } });
    const r0 = all.body.rows.find((r) => r.id === "r0")!;
    expect(r0.deletedAt).toBeUndefined();
    expect(r0.data).toEqual({ id: "r0", n: 0 });
  });

  it("never shows another household's rows", async () => {
    const mine = await pull("?since=0", cal);
    expect(mine.body.rows.map((r) => r.id)).toEqual(["calpet"]);
    const theirs = await pull("?since=0", amy);
    expect(theirs.body.rows.some((r) => r.id === "calpet")).toBe(false);
  });

  it("validates since and limit", async () => {
    expect((await pull("?since=-1")).status).toBe(400);
    expect((await pull("?since=abc")).status).toBe(400);
    expect((await pull("?limit=0")).status).toBe(400);
    expect((await pull("?limit=501")).status).toBe(400);
    expect((await pull("")).status).toBe(200);
  });
});
