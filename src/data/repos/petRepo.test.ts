import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { petRepo } from "@/data/repos/petRepo";
import type { NewPet } from "@/data/types";

const base: NewPet = {
  name: "小黑",
  species: "dog",
  sex: "male",
  chipHistory: [],
  anniversaries: [],
};

describe("petRepo", () => {
  beforeEach(async () => {
    await db.pets.clear();
  });

  it("creates a pet with id and timestamps", async () => {
    const pet = await petRepo.create(base);
    expect(pet.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(pet.createdAt).toBe(pet.updatedAt);
    expect(await petRepo.get(pet.id)).toEqual(pet);
  });

  it("lists active pets in creation order and hides archived ones", async () => {
    const a = await petRepo.create({ ...base, name: "A" });
    await new Promise((r) => setTimeout(r, 2)); // createdAt must differ for a deterministic order
    const b = await petRepo.create({ ...base, name: "B", species: "cat" });
    await petRepo.archive(a.id);
    expect((await petRepo.listActive()).map((p) => p.name)).toEqual(["B"]);
    expect((await petRepo.listAll()).map((p) => p.name)).toEqual(["A", "B"]);
    await petRepo.unarchive(a.id);
    expect((await petRepo.listActive()).map((p) => p.name)).toEqual(["A", "B"]);
    expect(b.species).toBe("cat");
  });

  it("update with an undefined value removes the key from the row", async () => {
    const pet = await petRepo.create({ ...base, breed: "柴犬" });
    await petRepo.update(pet.id, { breed: undefined });
    const after = await petRepo.get(pet.id);
    expect(Object.hasOwn(after!, "breed")).toBe(false);
  });

  it("update patches fields and bumps updatedAt", async () => {
    const pet = await petRepo.create(base);
    await new Promise((r) => setTimeout(r, 2));
    await petRepo.update(pet.id, { breed: "柴犬", neutered: true });
    const after = await petRepo.get(pet.id);
    expect(after?.breed).toBe("柴犬");
    expect(after?.neutered).toBe(true);
    expect(after!.updatedAt > pet.updatedAt).toBe(true);
  });

  it("marks the row dirty on create, update, archive and unarchive", async () => {
    const pet = await petRepo.create({ name: "小黑", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [] });
    expect(pet.dirty).toBe(1);
    for (const op of [() => petRepo.update(pet.id, { name: "黑黑" }), () => petRepo.archive(pet.id), () => petRepo.unarchive(pet.id)]) {
      await db.pets.update(pet.id, { dirty: 0 });
      await op();
      expect((await db.pets.get(pet.id))?.dirty).toBe(1);
    }
  });
});
