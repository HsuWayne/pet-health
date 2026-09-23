import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { backupRepo } from "@/data/repos/backupRepo";
import { petRepo } from "@/data/repos/petRepo";
import { photoRepo } from "@/data/repos/photoRepo";
import { recordRepo } from "@/data/repos/recordRepo";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import { settingsRepo } from "@/data/repos/settingsRepo";

async function clearAll() {
  await Promise.all([db.pets.clear(), db.records.clear(), db.photos.clear(), db.settings.clear(), db.schedules.clear()]);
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
        { pets: [{ id: "p1", name: "NEW", species: "dog", sex: "male", chipHistory: [], anniversaries: [], createdAt: now, updatedAt: now }], records: [dup, dup], photos: [], settings: [], schedules: [] },
        new Map(),
      ),
    ).rejects.toThrow();
    expect((await db.pets.toArray()).map((p) => p.id)).toEqual([old.id]);
    expect(await db.records.count()).toBe(0);
  });

  it("exports and restores schedules", async () => {
    const pet = await petRepo.create({ name: "A", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    const s = await scheduleRepo.add({ petId: pet.id, recordType: "medication", title: "藥", rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01" });
    const { data, photos } = await backupRepo.exportAll();
    expect(data.schedules.map((x) => x.id)).toEqual([s.id]);

    await backupRepo.replaceAll({ ...data, schedules: [{ ...data.schedules[0], title: "改" }] }, photos);
    expect((await scheduleRepo.get(s.id))?.title).toBe("改");
  });
});
