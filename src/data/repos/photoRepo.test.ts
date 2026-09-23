import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { photoRepo } from "@/data/repos/photoRepo";
import { petRepo } from "@/data/repos/petRepo";
import { recordRepo } from "@/data/repos/recordRepo";

describe("photoRepo", () => {
  beforeEach(async () => {
    await db.pets.clear();
    await db.records.clear();
    await db.photos.clear();
  });

  it("stores a blob with its size and dimensions", async () => {
    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/jpeg" });
    const photo = await photoRepo.add(blob, 1600, 1200);
    expect(photo.byteSize).toBe(4);
    const stored = await photoRepo.get(photo.id);
    expect(stored?.width).toBe(1600);
    expect(stored?.height).toBe(1200);
    expect(new Uint8Array(await stored!.blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it("removes a photo and lists all", async () => {
    const a = await photoRepo.add(new Blob([new Uint8Array([1])]), 10, 10);
    await photoRepo.add(new Blob([new Uint8Array([2])]), 10, 10);
    await photoRepo.remove(a.id);
    expect((await photoRepo.listAll()).length).toBe(1);
    expect(await photoRepo.get(a.id)).toBeUndefined();
  });

  it("sweepOrphans deletes unreferenced photos older than an hour", async () => {
    const avatar = await photoRepo.add(new Blob([new Uint8Array([1])]), 1, 1);
    const attached = await photoRepo.add(new Blob([new Uint8Array([2])]), 1, 1);
    const oldOrphan = await photoRepo.add(new Blob([new Uint8Array([3])]), 1, 1);
    const freshOrphan = await photoRepo.add(new Blob([new Uint8Array([4])]), 1, 1);
    const pet = await petRepo.create({ name: "A", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], photoId: avatar.id });
    await recordRepo.add({ petId: pet.id, type: "water", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [attached.id], payload: { amountMl: 1 }, source: "manual" });
    const twoHoursAgo = new Date(Date.now() - 2 * 3_600_000).toISOString();
    await db.photos.update(oldOrphan.id, { createdAt: twoHoursAgo });

    expect(await photoRepo.sweepOrphans()).toBe(1);
    expect((await photoRepo.listAll()).map((p) => p.id).sort()).toEqual([avatar.id, attached.id, freshOrphan.id].sort());
  });
});
