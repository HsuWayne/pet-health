import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { inventoryRepo } from "@/data/repos/inventoryRepo";
import { toyRepo } from "@/data/repos/toyRepo";
import { petRepo } from "@/data/repos/petRepo";
import { photoRepo } from "@/data/repos/photoRepo";
import { recordRepo } from "@/data/repos/recordRepo";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import { syncRepo } from "@/data/repos/syncRepo";
import type { ServerRow } from "@/domain/sync/types";

const t0 = "2026-09-24T09:00:00.000Z";
const t1 = "2026-09-24T10:00:00.000Z";
const t2 = "2026-09-24T11:00:00.000Z";
/** Earlier than any local edit made with the real clock, so a dirty local row always wins. */
const past = "2000-01-01T00:00:00.000Z";

function newPet(name = "小黑") {
  return petRepo.create({ name, species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
}
function newRecord(petId: string, occurrenceKey?: string) {
  return recordRepo.add({ petId, type: "water", occurredAt: t1, photoIds: [], payload: { ml: 100 }, source: occurrenceKey ? "todo" : "manual", occurrenceKey });
}
function serverPet(id: string, updatedAt: string, rev: number, extra: Record<string, unknown> = {}): ServerRow {
  return { table: "pets", id, rev, updatedAt, data: { id, name: "遠端", species: "cat", sex: "unknown", chipHistory: [], anniversaries: [], createdAt: t0, updatedAt, ...extra } };
}

describe("syncRepo", () => {
  beforeEach(async () => {
    await Promise.all([db.pets.clear(), db.records.clear(), db.schedules.clear(), db.inventory.clear(), db.toys.clear(), db.photos.clear(), db.settings.clear()]);
  });

  it("counts and collects dirty rows across the five tables, stripping dirty/rev", async () => {
    const pet = await newPet();
    await newRecord(pet.id);
    const s = await scheduleRepo.add({ petId: pet.id, recordType: "medication", title: "藥", rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01" });
    await inventoryRepo.add({ name: "飼料", unit: "g", packageSize: 2000, links: [{ scheduleId: s.id, qtyPerEvent: 50 }], stockQty: 100, stockAt: "2026-10-01", leadDays: 3, expenseCategory: "food" });
    await toyRepo.add({ name: "繩結球", category: "rope", petId: null, favorite: false, cleanings: [] });
    expect(await syncRepo.countDirty()).toBe(5);
    const rows = await syncRepo.collectDirty(10);
    expect(rows.map((r) => r.table)).toEqual(["pets", "records", "schedules", "inventory", "toys"]);
    expect(rows[0]).toMatchObject({ id: pet.id, updatedAt: pet.updatedAt });
    expect(rows[0].data).not.toHaveProperty("dirty");
    expect(rows[0].data).toMatchObject({ name: "小黑" });
    expect(rows[3].data).toMatchObject({ name: "飼料", links: [{ scheduleId: s.id, qtyPerEvent: 50 }] });
    expect(await syncRepo.collectDirty(2)).toHaveLength(2);
  });

  it("applyPulled writes an inventory row clean with its rev", async () => {
    const row: ServerRow = { table: "inventory", id: "i1", rev: 5, updatedAt: t1, data: { id: "i1", name: "遠端飼料", unit: "g", packageSize: 1, links: [], stockQty: 0, stockAt: "2026-10-01", leadDays: 3, expenseCategory: "food", createdAt: t0, updatedAt: t1 } };
    await syncRepo.applyPulled([row], 5);
    expect(await db.inventory.get("i1")).toMatchObject({ name: "遠端飼料", dirty: 0, rev: 5 });
  });

  it("applyPulled writes a toys row clean with its rev", async () => {
    const row: ServerRow = { table: "toys", id: "t1", rev: 6, updatedAt: t1, data: { id: "t1", name: "遠端玩具", category: "ball", petId: null, favorite: true, cleanings: ["2026-10-20"], createdAt: t0, updatedAt: t1 } };
    await syncRepo.applyPulled([row], 6);
    expect(await db.toys.get("t1")).toMatchObject({ name: "遠端玩具", petId: null, dirty: 0, rev: 6 });
  });

  it("markClean clears dirty and stores rev, but keeps a row edited in flight dirty", async () => {
    const pet = await newPet();
    const [row] = await syncRepo.collectDirty(10);
    await new Promise((r) => setTimeout(r, 2)); // the in-flight edit must get a later updatedAt
    await petRepo.update(pet.id, { name: "改了" });
    await syncRepo.markClean([{ table: "pets", id: pet.id, rev: 7, updatedAt: row.updatedAt }]);
    expect((await db.pets.get(pet.id))?.dirty).toBe(1);
    const [again] = await syncRepo.collectDirty(10);
    await syncRepo.markClean([{ table: "pets", id: pet.id, rev: 8, updatedAt: again.updatedAt }]);
    expect(await db.pets.get(pet.id)).toMatchObject({ dirty: 0, rev: 8 });
    expect(await syncRepo.countDirty()).toBe(0);
  });

  it("applyPulled inserts, overwrites clean rows, keeps newer dirty rows, and advances the cursor last", async () => {
    const pet = await newPet();
    await syncRepo.markClean([{ table: "pets", id: pet.id, rev: 1, updatedAt: pet.updatedAt }]);
    const dirtyPet = await newPet("本機新");
    await syncRepo.applyPulled(
      [serverPet("new1", t1, 5), serverPet(pet.id, t2, 6, { name: "遠端改" }), serverPet(dirtyPet.id, past, 7, { name: "遠端舊" })],
      7,
    );
    expect(await db.pets.get("new1")).toMatchObject({ name: "遠端", dirty: 0, rev: 5 });
    expect(await db.pets.get(pet.id)).toMatchObject({ name: "遠端改", dirty: 0, rev: 6 });
    expect(await db.pets.get(dirtyPet.id)).toMatchObject({ name: "本機新", dirty: 1 });
    expect(await syncRepo.getCursor()).toBe(7);
    await syncRepo.applyPulled([serverPet("new2", t1, 9)], null);
    expect(await syncRepo.getCursor()).toBe(7);
  });

  it("applyPulled drops a different local record that holds the same occurrenceKey", async () => {
    const pet = await newPet();
    const mine = await newRecord(pet.id, "s1:2026-09-24:08:00");
    const remote: ServerRow = { table: "records", id: "theirs", rev: 3, updatedAt: t2, data: { id: "theirs", petId: pet.id, type: "water", occurredAt: t1, photoIds: [], payload: {}, source: "todo", occurrenceKey: "s1:2026-09-24:08:00", createdAt: t2, updatedAt: t2 } };
    await syncRepo.applyPulled([remote], 3);
    expect(await db.records.get(mine.id)).toBeUndefined();
    expect(await db.records.get("theirs")).toMatchObject({ occurrenceKey: "s1:2026-09-24:08:00", dirty: 0 });
  });

  it("applies a soft delete as a row, not a physical delete", async () => {
    await syncRepo.applyPulled([{ ...serverPet("gone", t1, 2), deletedAt: t1, data: { ...serverPet("gone", t1, 2).data, deletedAt: t1 } }], 2);
    expect(await db.pets.get("gone")).toMatchObject({ deletedAt: t1, dirty: 0 });
    expect(await petRepo.listAll()).toEqual([]);
  });

  it("deleteLocal removes the row physically", async () => {
    const pet = await newPet();
    await syncRepo.deleteLocal("pets", pet.id);
    expect(await db.pets.get(pet.id)).toBeUndefined();
  });

  it("markAllDirty flags every row and resets the cursor, leaving the synced household id alone", async () => {
    const pet = await newPet();
    await syncRepo.markClean([{ table: "pets", id: pet.id, rev: 1, updatedAt: pet.updatedAt }]);
    await settingsRepo.set(SETTING_KEYS.syncCursor, 9);
    await syncRepo.setSyncHouseholdId("hA");
    await syncRepo.markAllDirty();
    expect((await db.pets.get(pet.id))?.dirty).toBe(1);
    expect(await syncRepo.getCursor()).toBe(0);
    expect(await syncRepo.getSyncHouseholdId()).toBe("hA");
  });

  it("wipeLocal clears everything except the account cache", async () => {
    const pet = await newPet();
    await newRecord(pet.id);
    await inventoryRepo.add({ name: "飼料", unit: "g", packageSize: 1, links: [], stockQty: 0, stockAt: "2026-10-01", leadDays: 3, expenseCategory: "food" });
    await toyRepo.add({ name: "A", category: "other", petId: null, favorite: false, cleanings: [] });
    await settingsRepo.set(SETTING_KEYS.account, { user: { id: "u" } });
    await settingsRepo.set(SETTING_KEYS.currentPetId, pet.id);
    await settingsRepo.set(SETTING_KEYS.syncCursor, 9);
    await syncRepo.setSyncHouseholdId("hA");
    await syncRepo.wipeLocal();
    expect(await db.pets.count()).toBe(0);
    expect(await db.records.count()).toBe(0);
    expect(await db.inventory.count()).toBe(0);
    expect(await db.toys.count()).toBe(0);
    expect(await settingsRepo.get(SETTING_KEYS.currentPetId, null)).toBeNull();
    expect(await syncRepo.getCursor()).toBe(0);
    expect(await syncRepo.getSyncHouseholdId()).toBeNull();
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toEqual({ user: { id: "u" } });
  });

  it("markAllDirty also flags uploaded photos", async () => {
    const p = await photoRepo.add(new Blob([new Uint8Array([1])], { type: "image/jpeg" }), 1, 1);
    await photoRepo.markUploaded(p.id);
    await syncRepo.markAllDirty();
    expect(await photoRepo.countDirty()).toBe(1);
  });
});
