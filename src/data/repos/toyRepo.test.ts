import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { toyRepo } from "@/data/repos/toyRepo";
import type { NewToy } from "@/data/types";

const toy = (extra: Partial<NewToy> = {}): NewToy => ({ name: "繩結球", category: "rope", petId: "p1", favorite: false, cleaningIntervalDays: 7, cleanings: [], ...extra });
const tick = () => new Promise((r) => setTimeout(r, 2));

describe("toyRepo", () => {
  beforeEach(() => db.toys.clear());

  it("adds a toy dirty, reads it back and lists alive toys by creation (archived included)", async () => {
    const a = await toyRepo.add(toy());
    expect(a.id).toHaveLength(36);
    expect(a.dirty).toBe(1);
    expect(await toyRepo.get(a.id)).toEqual(a);
    await tick();
    const b = await toyRepo.add(toy({ name: "B" }));
    await tick();
    const c = await toyRepo.add(toy({ name: "C", archivedAt: "2026-10-29T00:00:00.000Z" }));
    await toyRepo.softDelete(b.id);
    expect((await toyRepo.listActive()).map((t) => t.id)).toEqual([a.id, c.id]);
    expect((await toyRepo.get(b.id))?.deletedAt).toBeDefined();
  });

  it("update bumps updatedAt and dirty, and removes an optional set to undefined", async () => {
    const a = await toyRepo.add(toy({ photoId: "ph1" }));
    await db.toys.update(a.id, { dirty: 0 });
    await tick();
    await toyRepo.update(a.id, { favorite: true, photoId: undefined, petId: null });
    const got = await toyRepo.get(a.id);
    expect(got).toMatchObject({ favorite: true, petId: null, dirty: 1 });
    expect(got).not.toHaveProperty("photoId");
    expect(got!.updatedAt > a.updatedAt).toBe(true);
  });

  it("markCleaned records today once; removeCleaning drops a day; both mark the row dirty", async () => {
    const a = await toyRepo.add(toy({ cleanings: ["2026-10-20"] }));
    await db.toys.update(a.id, { dirty: 0 });
    await toyRepo.markCleaned(a.id, "2026-10-30");
    await toyRepo.markCleaned(a.id, "2026-10-30");
    expect(await toyRepo.get(a.id)).toMatchObject({ cleanings: ["2026-10-30", "2026-10-20"], dirty: 1 });
    await toyRepo.removeCleaning(a.id, "2026-10-30");
    expect((await toyRepo.get(a.id))?.cleanings).toEqual(["2026-10-20"]);
    await expect(toyRepo.markCleaned("missing", "2026-10-30")).resolves.toBeUndefined();
  });
});
