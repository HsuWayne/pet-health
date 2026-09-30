import { Dexie } from "dexie";
import { describe, expect, it } from "vitest";
import { AppDB } from "@/data/db";

describe("AppDB v5 upgrade", () => {
  it("marks every existing pet, record and schedule dirty", async () => {
    const name = `upgrade-${crypto.randomUUID()}`;
    const legacy = new Dexie(name);
    legacy.version(4).stores({
      settings: "key",
      pets: "id, archivedAt, updatedAt",
      records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey",
      photos: "id",
      schedules: "id, petId, updatedAt",
    });
    await legacy.table("pets").add({ id: "p1", name: "小黑", createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "2026-09-01T00:00:00.000Z" });
    await legacy.table("records").add({ id: "r1", petId: "p1", type: "water", occurredAt: "2026-09-01T00:00:00.000Z", photoIds: [], payload: {}, source: "manual", createdAt: "x", updatedAt: "x" });
    await legacy.table("schedules").add({ id: "s1", petId: "p1", updatedAt: "x" });
    legacy.close();

    const upgraded = new AppDB(name);
    expect((await upgraded.pets.get("p1"))?.dirty).toBe(1);
    expect((await upgraded.records.get("r1"))?.dirty).toBe(1);
    expect((await upgraded.schedules.get("s1"))?.dirty).toBe(1);
    expect(await upgraded.pets.where("dirty").equals(1).count()).toBe(1);
    upgraded.close();
  });
});

describe("AppDB v6 upgrade", () => {
  it("marks every existing photo dirty", async () => {
    const name = `upgrade-${crypto.randomUUID()}`;
    const legacy = new Dexie(name);
    legacy.version(5).stores({
      settings: "key",
      pets: "id, archivedAt, updatedAt, dirty",
      records: "id, petId, occurredAt, [petId+occurredAt], [petId+type+occurredAt], &occurrenceKey, dirty",
      photos: "id",
      schedules: "id, petId, updatedAt, dirty",
    });
    await legacy.table("photos").add({ id: "ph1", bytes: new Uint8Array([1]).buffer, type: "image/jpeg", width: 1, height: 1, byteSize: 1, createdAt: "2026-09-01T00:00:00.000Z" });
    legacy.close();

    const upgraded = new AppDB(name);
    expect((await upgraded.photos.get("ph1"))?.dirty).toBe(1);
    expect(await upgraded.photos.where("dirty").equals(1).count()).toBe(1);
    upgraded.close();
  });
});
