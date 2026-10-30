import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { photoRepo } from "@/data/repos/photoRepo";
import { petRepo } from "@/data/repos/petRepo";
import { recordRepo } from "@/data/repos/recordRepo";
import { toyRepo } from "@/data/repos/toyRepo";

describe("photoRepo", () => {
  beforeEach(async () => {
    await db.pets.clear();
    await db.records.clear();
    await db.photos.clear();
    await db.toys.clear();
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
    const toyPhoto = await photoRepo.add(new Blob([new Uint8Array([5])]), 1, 1);
    const pet = await petRepo.create({ name: "A", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], photoId: avatar.id });
    await recordRepo.add({ petId: pet.id, type: "water", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [attached.id], payload: { amountMl: 1 }, source: "manual" });
    await toyRepo.add({ name: "T", category: "ball", petId: pet.id, favorite: false, cleanings: [], photoId: toyPhoto.id });
    const twoHoursAgo = new Date(Date.now() - 2 * 3_600_000).toISOString();
    await db.photos.update(oldOrphan.id, { createdAt: twoHoursAgo });
    await db.photos.update(toyPhoto.id, { createdAt: twoHoursAgo });

    expect(await photoRepo.sweepOrphans()).toBe(1);
    expect((await photoRepo.listAll()).map((p) => p.id).sort()).toEqual([avatar.id, attached.id, freshOrphan.id, toyPhoto.id].sort());
  });

  it("new photos are dirty; listDirty, countDirty and markUploaded track upload state", async () => {
    const a = await photoRepo.add(new Blob([new Uint8Array([1])], { type: "image/jpeg" }), 1, 1);
    const b = await photoRepo.add(new Blob([new Uint8Array([2])], { type: "image/jpeg" }), 1, 1);
    expect(a.dirty).toBe(1);
    expect(await photoRepo.countDirty()).toBe(2);
    expect(await photoRepo.listDirty(1)).toHaveLength(1);
    await photoRepo.markUploaded(a.id);
    expect(await photoRepo.countDirty()).toBe(1);
    expect((await photoRepo.listDirty(10)).map((p) => p.id)).toEqual([b.id]);
    expect((await photoRepo.get(a.id))?.dirty).toBe(0);
  });

  it("listPending and countPending see only dirty photos a pet, a live record or a live toy references", async () => {
    const avatar = await photoRepo.add(new Blob([new Uint8Array([1])], { type: "image/jpeg" }), 1, 1);
    const attached = await photoRepo.add(new Blob([new Uint8Array([2])], { type: "image/jpeg" }), 1, 1);
    const onDeleted = await photoRepo.add(new Blob([new Uint8Array([3])], { type: "image/jpeg" }), 1, 1);
    const loose = await photoRepo.add(new Blob([new Uint8Array([4])], { type: "image/jpeg" }), 1, 1);
    const uploaded = await photoRepo.add(new Blob([new Uint8Array([5])], { type: "image/jpeg" }), 1, 1);
    const onToy = await photoRepo.add(new Blob([new Uint8Array([6])], { type: "image/jpeg" }), 1, 1);
    await photoRepo.markUploaded(uploaded.id);
    await toyRepo.add({ name: "T", category: "ball", petId: null, favorite: false, cleanings: [], photoId: onToy.id });
    const pet = await petRepo.create({ name: "A", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], photoId: avatar.id });
    const base = { petId: pet.id, type: "water", occurredAt: "2026-09-17T00:00:00.000Z", payload: { amountMl: 1 }, source: "manual" } as const;
    await recordRepo.add({ ...base, photoIds: [attached.id, uploaded.id] });
    const gone = await recordRepo.add({ ...base, photoIds: [onDeleted.id] });
    await recordRepo.softDelete(gone.id);

    expect(await photoRepo.countPending()).toBe(3);
    expect((await photoRepo.listPending(10)).map((p) => p.id).sort()).toEqual([avatar.id, attached.id, onToy.id].sort());
    expect(await photoRepo.listPending(1)).toHaveLength(1);

    // a photo picked in a form that is still open becomes pending once its record exists
    await recordRepo.add({ ...base, photoIds: [loose.id] });
    expect(await photoRepo.countPending()).toBe(4);
    expect((await photoRepo.listPending(10)).map((p) => p.id)).toContain(loose.id);
  });

  it("putRemote stores a clean photo and is idempotent", async () => {
    const meta = { id: "remote-1", width: 10, height: 20, byteSize: 3, createdAt: "2026-09-30T00:00:00.000Z" };
    await photoRepo.putRemote(meta, new Uint8Array([1, 2, 3]).buffer);
    await photoRepo.putRemote(meta, new Uint8Array([1, 2, 3]).buffer);
    const p = await photoRepo.get("remote-1");
    expect(p).toMatchObject({ width: 10, height: 20, byteSize: 3, dirty: 0 });
    expect(p!.blob.type).toBe("image/jpeg");
    expect(new Uint8Array(await p!.blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(await photoRepo.countDirty()).toBe(0);
    expect(await photoRepo.listAll()).toHaveLength(1);
  });

  it("rows restored from a backup are dirty", () => {
    const row = photoRepo.rowFromBytes({ id: "x", width: 1, height: 1, byteSize: 1, createdAt: "2026-09-30T00:00:00.000Z" }, new Uint8Array([1]));
    expect(row.dirty).toBe(1);
  });
});
