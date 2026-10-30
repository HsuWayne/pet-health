import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { kvPhotoStore, photoKey } from "../photos/store";
import { SWEEP_DELETE_AFTER_MS, SWEEP_DELETE_LIMIT, sweepPhotos } from "../photos/sweep";
import { createTestEnv, seedUser, signedInHeaders, type TestEnv } from "./harness";

const NOW = new Date("2026-09-30T19:17:00.000Z");
const LATER = new Date(NOW.getTime() + 8 * 24 * 60 * 60 * 1000); // past the seven-day delete grace
const OLD = "2026-09-28T00:00:00.000Z"; // uploaded more than 24 h before NOW
const FRESH = "2026-09-30T10:00:00.000Z"; // uploaded less than 24 h before NOW
const MARKED_LONG_AGO = "2026-09-20T00:00:00.000Z"; // marked more than seven days before NOW

describe("sweepPhotos", () => {
  let t: TestEnv;
  let hid: string;
  beforeAll(async () => {
    t = await createTestEnv();
    hid = await household("amy");
  });
  afterAll(() => t.dispose());

  async function household(user: string): Promise<string> {
    await seedUser(t.db, { id: user });
    const h = await signedInHeaders(t.db, user);
    await t.app.request("/api/households", { method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ name: user }) }, t.env);
    return (await t.db.prepare("SELECT household_id FROM users WHERE id = ?").bind(user).first<{ household_id: string }>())!.household_id;
  }
  async function photo(id: string, uploadedAt: string, household = hid) {
    await t.db.prepare("INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at) VALUES (?, ?, 1, 1, 1, ?, ?)").bind(household, id, uploadedAt, uploadedAt).run();
    await t.env.PHOTOS.put(photoKey(household, id), new Uint8Array([1]).buffer);
  }
  async function syncRow(table: string, id: string, data: Record<string, unknown>, deletedAt: string | null = null, household = hid) {
    await t.db.prepare("INSERT INTO sync_rows (household_id, table_name, id, rev, updated_at, deleted_at, data) VALUES (?, ?, ?, 1, ?, ?, ?)").bind(household, table, id, OLD, deletedAt, JSON.stringify(data)).run();
  }
  async function deletedAtOf(id: string, household = hid) {
    return (await t.db.prepare("SELECT deleted_at FROM photos WHERE household_id = ? AND id = ?").bind(household, id).first<{ deleted_at: string | null }>())?.deleted_at;
  }
  function kvValue(id: string, household = hid) {
    return t.env.PHOTOS.get(photoKey(household, id), "arrayBuffer");
  }

  it("marks only unreferenced photos past the grace period, and deletes them from KV and D1 seven days after marking", async () => {
    expect(SWEEP_DELETE_AFTER_MS).toBe(7 * 24 * 60 * 60 * 1000);
    await photo("avatar", OLD);
    await photo("attached", OLD);
    await photo("on-deleted-record", OLD);
    await photo("orphan-old", OLD);
    await photo("orphan-fresh", FRESH);
    await photo("on-toy", OLD);
    await photo("on-deleted-toy", OLD);
    await syncRow("pets", "p1", { id: "p1", photoId: "avatar" });
    await syncRow("toys", "t1", { id: "t1", photoId: "on-toy", archivedAt: OLD });
    await syncRow("toys", "t2", { id: "t2", photoId: "on-deleted-toy" }, OLD);
    await syncRow("pets", "p2", { id: "p2" }); // no photoId: must not poison the NOT IN list with NULL
    await syncRow("records", "r1", { id: "r1", photoIds: ["attached"] });
    await syncRow("records", "r2", { id: "r2", photoIds: ["on-deleted-record"] }, OLD);
    await syncRow("records", "r3", { id: "r3" }); // legacy row without photoIds

    // run 1: mark only, nothing is deleted inside the grace
    expect(await sweepPhotos(t.env, NOW)).toEqual({ marked: 3, revived: 0, deleted: 0 });
    expect(await deletedAtOf("on-deleted-record")).toBe(NOW.toISOString());
    expect(await deletedAtOf("on-deleted-toy")).toBe(NOW.toISOString());
    expect(await deletedAtOf("on-toy")).toBeNull();
    expect(await deletedAtOf("orphan-old")).toBe(NOW.toISOString());
    expect(await kvValue("orphan-old")).not.toBeNull();
    expect(await deletedAtOf("avatar")).toBeNull();
    expect(await deletedAtOf("attached")).toBeNull();
    expect(await deletedAtOf("orphan-fresh")).toBeNull();

    // run 2, eight days later: the marked rows go, row and KV value
    const second = await sweepPhotos(t.env, LATER);
    expect(second.deleted).toBe(3);
    expect(second.revived).toBe(0);
    expect(await kvValue("on-toy")).not.toBeNull();
    expect(await deletedAtOf("on-deleted-record")).toBeUndefined();
    expect(await deletedAtOf("orphan-old")).toBeUndefined();
    expect(await kvValue("orphan-old")).toBeNull();
    expect(await kvValue("on-deleted-record")).toBeNull();
    expect(await deletedAtOf("avatar")).toBeNull();
    expect(await deletedAtOf("attached")).toBeNull();
    expect(await kvValue("attached")).not.toBeNull();
    // the photo that was fresh at run 1 is only marked now (its own grace starts), never deleted in the same run
    expect(second.marked).toBe(1);
    expect(await deletedAtOf("orphan-fresh")).toBe(LATER.toISOString());
    expect(await kvValue("orphan-fresh")).not.toBeNull();
  });

  it("a toy photo is referenced until the toy is soft-deleted", async () => {
    const h = await household("ben");
    await photo("toy-photo", OLD, h);
    await syncRow("toys", "toy", { id: "toy", photoId: "toy-photo", archivedAt: OLD }, null, h);
    expect((await sweepPhotos(t.env, NOW)).marked).toBe(0);
    await t.db.prepare("UPDATE sync_rows SET deleted_at = ? WHERE household_id = ? AND table_name = 'toys' AND id = 'toy'").bind(OLD, h).run();
    expect((await sweepPhotos(t.env, NOW)).marked).toBe(1);
    expect(await deletedAtOf("toy-photo", h)).toBe(NOW.toISOString());
  });

  it("revives a marked photo that a record pushed later references, and never deletes it", async () => {
    const h = await household("rita");
    await photo("late", OLD, h);
    expect((await sweepPhotos(t.env, NOW)).marked).toBe(1);
    expect(await deletedAtOf("late", h)).toBe(NOW.toISOString());

    await syncRow("records", "late-record", { id: "late-record", photoIds: ["late"] }, null, h);
    const res = await sweepPhotos(t.env, LATER);
    expect(res.revived).toBe(1);
    expect(await deletedAtOf("late", h)).toBeNull();
    expect(await kvValue("late", h)).not.toBeNull();
  });

  it("a JSON null inside photoIds does not stop the household's other orphans from being marked", async () => {
    const h = await household("nell");
    await photo("n-attached", OLD, h);
    await photo("n-orphan", OLD, h);
    await syncRow("records", "n-record", { id: "n-record", photoIds: ["n-attached", null] }, null, h);
    await sweepPhotos(t.env, NOW);
    expect(await deletedAtOf("n-orphan", h)).toBe(NOW.toISOString());
    expect(await deletedAtOf("n-attached", h)).toBeNull();
  });

  it("marks and revives within one household only", async () => {
    const h1 = await household("iris");
    const h2 = await household("jack");
    // the same id in both households: only h2 references it
    await photo("same", OLD, h1);
    await photo("same", OLD, h2);
    await syncRow("records", "j-record", { id: "j-record", photoIds: ["same", "i-marked"] }, null, h2);
    // a marked photo of h1 that only h2 references stays marked
    await photo("i-marked", OLD, h1);
    await t.db.prepare("UPDATE photos SET deleted_at = ? WHERE household_id = ? AND id = 'i-marked'").bind(NOW.toISOString(), h1).run();

    await sweepPhotos(t.env, NOW);
    expect(await deletedAtOf("same", h1)).toBe(NOW.toISOString());
    expect(await deletedAtOf("same", h2)).toBeNull();
    expect(await deletedAtOf("i-marked", h1)).toBe(NOW.toISOString());
  });

  it("marks a live photo whose household no longer exists, then deletes it through the store", async () => {
    await photo("gone-photo", OLD, "deleted-household"); // an upload that raced the household's deletion
    const kept = await household("olga");
    await photo("o-attached", OLD, kept);
    await syncRow("records", "o-record", { id: "o-record", photoIds: ["o-attached"] }, null, kept);

    const first = await sweepPhotos(t.env, NOW);
    expect(first.deleted).toBe(0);
    expect(await deletedAtOf("gone-photo", "deleted-household")).toBe(NOW.toISOString());
    expect(await deletedAtOf("o-attached", kept)).toBeNull();

    const second = await sweepPhotos(t.env, LATER);
    expect(second.deleted).toBeGreaterThanOrEqual(1);
    expect(await deletedAtOf("gone-photo", "deleted-household")).toBeUndefined();
    expect(await kvValue("gone-photo", "deleted-household")).toBeNull();
    expect(await deletedAtOf("o-attached", kept)).toBeNull();
    expect(await kvValue("o-attached", kept)).not.toBeNull();
  });

  it("deletes at most SWEEP_DELETE_LIMIT rows per run", async () => {
    for (let i = 0; i < SWEEP_DELETE_LIMIT + 5; i++) {
      await t.db.prepare("INSERT INTO photos (household_id, id, byte_size, width, height, created_at, uploaded_at, deleted_at) VALUES (?, ?, 1, 1, 1, ?, ?, ?)").bind(hid, `bulk${i}`, OLD, OLD, MARKED_LONG_AGO).run();
    }
    const res = await sweepPhotos(t.env, NOW);
    expect(res.deleted).toBe(SWEEP_DELETE_LIMIT);
    expect((await t.db.prepare("SELECT count(*) AS n FROM photos WHERE id LIKE 'bulk%'").first<{ n: number }>())?.n).toBe(5);
    expect((await sweepPhotos(t.env, NOW)).deleted).toBe(5);
  });

  it("stops the run when the store fails, keeping the rows it could not delete", async () => {
    await photo("stuck-a", OLD);
    await photo("stuck-b", OLD);
    await t.db.prepare("UPDATE photos SET deleted_at = ? WHERE id IN ('stuck-a', 'stuck-b')").bind(MARKED_LONG_AGO).run();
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
    expect((await t.db.prepare("SELECT count(*) AS n FROM photos WHERE id IN ('stuck-a', 'stuck-b')").first<{ n: number }>())?.n).toBe(1);
  });
});
