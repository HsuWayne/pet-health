import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { photoRepo } from "@/data/repos/photoRepo";

describe("photoRepo", () => {
  beforeEach(async () => {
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
});
