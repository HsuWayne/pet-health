import { db } from "@/data/db";
import type { NewPet, Pet } from "@/data/types";
import { nowIso } from "@/domain/time";

function notDeleted(p: Pet): boolean {
  return !p.deletedAt;
}

export const petRepo = {
  async listActive(): Promise<Pet[]> {
    const pets = await db.pets.filter((p) => notDeleted(p) && !p.archivedAt).toArray();
    return pets.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },
  async listAll(): Promise<Pet[]> {
    const pets = await db.pets.filter(notDeleted).toArray();
    return pets.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },
  get(id: string): Promise<Pet | undefined> {
    return db.pets.get(id);
  },
  async create(input: NewPet): Promise<Pet> {
    const now = nowIso();
    const pet: Pet = { ...input, id: crypto.randomUUID(), createdAt: now, updatedAt: now, dirty: 1 };
    await db.pets.add(pet);
    return pet;
  },
  async update(id: string, patch: Partial<NewPet>): Promise<void> {
    await db.pets.update(id, { ...patch, updatedAt: nowIso(), dirty: 1 });
  },
  async archive(id: string): Promise<void> {
    const now = nowIso();
    await db.pets.update(id, { archivedAt: now, updatedAt: now, dirty: 1 });
  },
  async unarchive(id: string): Promise<void> {
    await db.pets.update(id, { archivedAt: undefined, updatedAt: nowIso(), dirty: 1 });
  },
};
