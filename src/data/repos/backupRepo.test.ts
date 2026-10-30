import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { backupRepo } from "@/data/repos/backupRepo";
import { inventoryRepo } from "@/data/repos/inventoryRepo";
import { petRepo } from "@/data/repos/petRepo";
import { photoRepo } from "@/data/repos/photoRepo";
import { recordRepo } from "@/data/repos/recordRepo";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import { toyRepo } from "@/data/repos/toyRepo";
import type { BackupData } from "@/domain/backup/schema";

async function clearAll() {
  await Promise.all([db.pets.clear(), db.records.clear(), db.photos.clear(), db.settings.clear(), db.schedules.clear(), db.inventory.clear(), db.toys.clear()]);
}

describe("backupRepo", () => {
  beforeEach(clearAll);

  it("exports every table and skips orphan photos", async () => {
    const pet = await petRepo.create({ name: "A", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    const used = await photoRepo.add(new Blob([new Uint8Array([9])]), 1, 1);
    await photoRepo.add(new Blob([new Uint8Array([8])]), 1, 1); // orphan
    await recordRepo.add({ petId: pet.id, type: "water", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [used.id], payload: { amountMl: 1 }, source: "manual" });
    await settingsRepo.set("currentPetId", pet.id);

    const { data, photos } = await backupRepo.exportAll();
    expect(data.pets).toHaveLength(1);
    expect(data.records).toHaveLength(1);
    expect(data.photos.map((p) => p.id)).toEqual([used.id]);
    expect([...photos.get(used.id)!]).toEqual([9]);
    expect(data.settings).toEqual([{ key: "currentPetId", value: pet.id }]);
  });

  it("exportAll counts referenced photos that are not local", async () => {
    const photo = await photoRepo.add(new Blob([new Uint8Array([7])], { type: "image/jpeg" }), 1, 1);
    const pet = await petRepo.create({ name: "A", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], photoId: "not-downloaded-avatar" });
    const base = { petId: pet.id, type: "water", occurredAt: "2026-09-17T00:00:00.000Z", payload: { amountMl: 1 }, source: "manual" } as const;
    await recordRepo.add({ ...base, photoIds: [photo.id] });
    expect((await backupRepo.exportAll()).missingPhotos).toBe(1);

    const rec = await recordRepo.add({ ...base, photoIds: ["not-downloaded", "not-downloaded-avatar"] });
    expect((await backupRepo.exportAll()).missingPhotos).toBe(2);
    await recordRepo.softDelete(rec.id);
    await petRepo.update(pet.id, { photoId: photo.id });
    expect((await backupRepo.exportAll()).missingPhotos).toBe(0);
  });

  it("replaceAll wipes existing data and writes the bundle", async () => {
    await petRepo.create({ name: "OLD", species: "cat", sex: "unknown", chipHistory: [], anniversaries: [] });
    const now = "2026-09-17T00:00:00.000Z";
    await backupRepo.replaceAll(
      {
        pets: [{ id: "p1", name: "NEW", species: "dog", sex: "male", chipHistory: [], anniversaries: [], createdAt: now, updatedAt: now }],
        records: [{ id: "r1", petId: "p1", type: "water", occurredAt: now, photoIds: ["ph1"], payload: { amountMl: 5 }, source: "import", createdAt: now, updatedAt: now }],
        photos: [{ id: "ph1", width: 2, height: 2, byteSize: 2, createdAt: now }],
        settings: [{ key: "currentPetId", value: "p1" }],
        schedules: [],
        inventory: [],
        toys: [],
      },
      new Map([["ph1", new Uint8Array([1, 2])]]),
    );
    expect((await db.pets.toArray()).map((p) => p.name)).toEqual(["NEW"]);
    expect((await recordRepo.get("r1"))?.payload).toEqual({ amountMl: 5 });
    const photo = await photoRepo.get("ph1");
    expect(photo?.byteSize).toBe(2);
    expect(new Uint8Array(await photo!.blob.arrayBuffer())).toEqual(new Uint8Array([1, 2]));
    expect(await settingsRepo.get("currentPetId", null)).toBe("p1");
  });

  it("replaceAll rolls back completely when a write fails", async () => {
    const old = await petRepo.create({ name: "KEEP", species: "cat", sex: "unknown", chipHistory: [], anniversaries: [] });
    const now = "2026-09-17T00:00:00.000Z";
    const dup = { id: "same", petId: "p1", type: "water", occurredAt: now, photoIds: [], payload: {}, source: "import" as const, createdAt: now, updatedAt: now };
    await expect(
      backupRepo.replaceAll(
        { pets: [{ id: "p1", name: "NEW", species: "dog", sex: "male", chipHistory: [], anniversaries: [], createdAt: now, updatedAt: now }], records: [dup, dup], photos: [], settings: [], schedules: [], inventory: [], toys: [] },
        new Map(),
      ),
    ).rejects.toThrow();
    expect((await db.pets.toArray()).map((p) => p.id)).toEqual([old.id]);
    expect(await db.records.count()).toBe(0);
  });

  it("exports and restores inventory", async () => {
    const pet = await petRepo.create({ name: "A", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    const s = await scheduleRepo.add({ petId: pet.id, recordType: "feeding", title: "早餐", rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01" });
    const i = await inventoryRepo.add({ name: "飼料", unit: "g", packageSize: 2000, links: [{ scheduleId: s.id, qtyPerEvent: 50 }], stockQty: 100, stockAt: "2026-10-01", leadDays: 3, expenseCategory: "food" });
    const { data, photos } = await backupRepo.exportAll();
    expect(data.inventory.map((x) => x.id)).toEqual([i.id]);
    expect(data.inventory[0]).not.toHaveProperty("dirty");

    await backupRepo.replaceAll({ ...data, inventory: [{ ...data.inventory[0], name: "改" }] }, photos);
    expect(await inventoryRepo.get(i.id)).toMatchObject({ name: "改", dirty: 1 });
  });

  it("exports and restores toys", async () => {
    const t = await toyRepo.add({ name: "繩結球", category: "rope", petId: null, favorite: false, cleanings: ["2026-10-20"] });
    const { data, photos } = await backupRepo.exportAll();
    expect(data.toys.map((x) => x.id)).toEqual([t.id]);
    expect(data.toys[0]).not.toHaveProperty("dirty");
    await backupRepo.replaceAll({ ...data, toys: [{ ...data.toys[0], name: "改" }] }, photos);
    expect(await toyRepo.get(t.id)).toMatchObject({ name: "改", petId: null, dirty: 1 });
  });

  it("exports and restores schedules", async () => {
    const pet = await petRepo.create({ name: "A", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    const s = await scheduleRepo.add({ petId: pet.id, recordType: "medication", title: "藥", rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01" });
    const { data, photos } = await backupRepo.exportAll();
    expect(data.schedules.map((x) => x.id)).toEqual([s.id]);

    await backupRepo.replaceAll({ ...data, schedules: [{ ...data.schedules[0], title: "改" }] }, photos);
    expect((await scheduleRepo.get(s.id))?.title).toBe("改");
  });

  it("exports rows without dirty/rev and without sync settings", async () => {
    await petRepo.create({ name: "小黑", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    await settingsRepo.set(SETTING_KEYS.syncCursor, 42);
    await settingsRepo.set(SETTING_KEYS.account, { user: { id: "u" } });
    await settingsRepo.set(SETTING_KEYS.currentPetId, "x");
    const { data } = await backupRepo.exportAll();
    expect(Object.keys(data.pets[0])).not.toContain("dirty");
    expect(Object.keys(data.pets[0])).not.toContain("rev");
    expect(data.settings.map((s) => s.key)).toEqual(["currentPetId"]);
  });

  it("restore marks every row dirty, drops the cursor and keeps the account cache", async () => {
    await settingsRepo.set(SETTING_KEYS.account, { user: { id: "u" } });
    await settingsRepo.set(SETTING_KEYS.syncCursor, 42);
    const pet = { id: "p9", name: "還原", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "2026-09-01T00:00:00.000Z" };
    await backupRepo.replaceAll({ pets: [pet], records: [], photos: [], settings: [{ key: "currentPetId", value: "p9" }], schedules: [], inventory: [], toys: [] } as BackupData, new Map());
    expect((await db.pets.get("p9"))?.dirty).toBe(1);
    expect(await settingsRepo.get(SETTING_KEYS.syncCursor, 0)).toBe(0);
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toEqual({ user: { id: "u" } });
    expect(await settingsRepo.get(SETTING_KEYS.currentPetId, null)).toBe("p9");
  });

  it("exports photo metadata without dirty and restores photos dirty", async () => {
    const photo = await photoRepo.add(new Blob([new Uint8Array([7])], { type: "image/jpeg" }), 1, 1);
    await photoRepo.markUploaded(photo.id);
    await petRepo.create({ name: "P", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], photoId: photo.id });
    const { data, photos } = await backupRepo.exportAll();
    expect(data.photos).toHaveLength(1);
    expect(data.photos[0]).not.toHaveProperty("dirty");
    await backupRepo.replaceAll(data, photos);
    expect((await photoRepo.get(photo.id))?.dirty).toBe(1);
  });
});
