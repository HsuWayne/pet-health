import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { kvPhotoStore, photoKey } from "../photos/store";
import { SWEEP_DELETE_LIMIT, sweepPhotos } from "../photos/sweep";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

const NOW = new Date("2026-09-30T19:17:00.000Z");
const OLD = "2026-09-28T00:00:00.000Z"; // uploaded more than 24 h before NOW
const FRESH = "2026-09-30T10:00:00.000Z"; // uploaded less than 24 h before NOW

describe("sweepPhotos", () => {
  let t: TestEnv;
  let hid: string;
  beforeAll(async () => {
    t = await createTestEnv();
    await seedUser(t.db, { id: "amy" });
    const amy = await signedInHeaders(t.db, "amy");
    await t.app.request("/api/households", { method: "POST", headers: { ...amy, "content-type": "application/json" }, body: JSON.stringify({ name: "A" }) }, t.env);
    hid = (await t.db.prepare("SELECT household_id FROM users WHERE id = 'amy'").first<{ household_id: string }>())!.household_id;
  });
  afterAll(() => t.dispose());

  async function photo(id: string, uploadedAt: string, household = hid) {
    await t.db.prepare("INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at) VALUES (?, ?, 1, 1, 1, ?, ?)").bind(household, id, uploadedAt, uploadedAt).run();
    await t.env.PHOTOS.put(photoKey(household, id), new Uint8Array([1]).buffer);
  }
  async function syncRow(table: string, id: string, data: Record<string, unknown>, deletedAt: string | null = null) {
    await t.db.prepare("INSERT INTO sync_rows (household_id, table_name, id, rev, updated_at, deleted_at, data) VALUES (?, ?, ?, 1, ?, ?, ?)").bind(hid, table, id, OLD, deletedAt, JSON.stringify(data)).run();
  }
  async function deletedAtOf(id: string) {
    return (await t.db.prepare("SELECT deleted_at FROM photos WHERE id = ?").bind(id).first<{ deleted_at: string | null }>())?.deleted_at;
  }

  it("marks only unreferenced photos past the grace period, then deletes marked ones from KV and D1", async () => {
    await photo("avatar", OLD);
    await photo("attached", OLD);
    await photo("on-deleted-record", OLD);
    await photo("orphan-old", OLD);
    await photo("orphan-fresh", FRESH);
    await syncRow("pets", "p1", { id: "p1", photoId: "avatar" });
    await syncRow("pets", "p2", { id: "p2" }); // no photoId: must not poison the NOT IN list with NULL
    await syncRow("records", "r1", { id: "r1", photoIds: ["attached"] });
    await syncRow("records", "r2", { id: "r2", photoIds: ["on-deleted-record"] }, OLD);
    await syncRow("records", "r3", { id: "r3" }); // legacy row without photoIds

    const first = await sweepPhotos(t.env, NOW);
    expect(first.marked).toBe(2);
    expect(first.deleted).toBe(2);
    expect(await deletedAtOf("avatar")).toBeNull();
    expect(await deletedAtOf("attached")).toBeNull();
    expect(await deletedAtOf("orphan-fresh")).toBeNull();
    // marked rows are deleted in the same run: row gone, KV value gone
    expect(await deletedAtOf("on-deleted-record")).toBeUndefined();
    expect(await deletedAtOf("orphan-old")).toBeUndefined();
    expect(await t.env.PHOTOS.get(photoKey(hid, "orphan-old"), "arrayBuffer")).toBeNull();
    expect(await t.env.PHOTOS.get(photoKey(hid, "attached"), "arrayBuffer")).not.toBeNull();

    const second = await sweepPhotos(t.env, NOW);
    expect(second).toEqual({ marked: 0, deleted: 0 });
  });

  it("deletes at most SWEEP_DELETE_LIMIT rows per run", async () => {
    for (let i = 0; i < SWEEP_DELETE_LIMIT + 5; i++) {
      await t.db.prepare("INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at, deleted_at) VALUES (?, ?, 1, 1, 1, ?, ?, ?)").bind(hid, `bulk${i}`, OLD, OLD, OLD).run();
    }
    const res = await sweepPhotos(t.env, NOW);
    expect(res.deleted).toBe(SWEEP_DELETE_LIMIT);
    expect((await t.db.prepare("SELECT count(*) AS n FROM photos WHERE deleted_at IS NOT NULL").first<{ n: number }>())?.n).toBe(5);
    expect((await sweepPhotos(t.env, NOW)).deleted).toBe(5);
  });

  it("stops the run when the store fails, keeping the rows it could not delete", async () => {
    await photo("stuck-a", OLD);
    await photo("stuck-b", OLD);
    await t.db.prepare("UPDATE photos SET deleted_at = ? WHERE id IN ('stuck-a', 'stuck-b')").bind(OLD).run();
    let calls = 0;
    const store = {
      ...kvPhotoStore(t.env.PHOTOS),
      delete: async (key: string) => {
        if (++calls === 2) throw new Error("kv limit");
        await t.env.PHOTOS.delete(key);
      },
    };
    const res = await sweepPhotos(t.env, NOW, store);
    expect(res.deleted).toBe(1);
    expect((await t.db.prepare("SELECT count(*) AS n FROM photos WHERE deleted_at IS NOT NULL").first<{ n: number }>())?.n).toBe(1);
  });
});
