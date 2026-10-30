import { db } from "@/data/db";
import type { NewToy, Toy } from "@/data/types";
import { nowIso } from "@/domain/time";
import { markCleanedPatch, removeCleaningPatch } from "@/domain/toys/cleaning";

function alive(t: Toy): boolean {
  return !t.deletedAt;
}

function byCreated(a: Toy, b: Toy): number {
  return a.createdAt.localeCompare(b.createdAt);
}

export const toyRepo = {
  async add(input: NewToy): Promise<Toy> {
    const now = nowIso();
    const toy: Toy = { ...input, id: crypto.randomUUID(), createdAt: now, updatedAt: now, dirty: 1 };
    await db.toys.add(toy);
    return toy;
  },
  /** Keys set to undefined are removed from the row (Dexie update semantics). */
  async update(id: string, patch: Partial<NewToy>): Promise<void> {
    await db.toys.update(id, { ...patch, updatedAt: nowIso(), dirty: 1 });
  },
  async softDelete(id: string): Promise<void> {
    const now = nowIso();
    await db.toys.update(id, { deletedAt: now, updatedAt: now, dirty: 1 });
  },
  get(id: string): Promise<Toy | undefined> {
    return db.toys.get(id);
  },
  /** Every toy that is not soft-deleted, archived ones included, oldest first. */
  async listActive(): Promise<Toy[]> {
    return (await db.toys.toArray()).filter(alive).sort(byCreated);
  },
  /** Records today's cleaning (once per day). A missing toy is a no-op. */
  async markCleaned(id: string, today: string): Promise<void> {
    await db.transaction("rw", db.toys, async () => {
      const toy = await db.toys.get(id);
      if (!toy) return;
      await db.toys.update(id, { ...markCleanedPatch(toy, today), updatedAt: nowIso(), dirty: 1 });
    });
  },
  async removeCleaning(id: string, day: string): Promise<void> {
    await db.transaction("rw", db.toys, async () => {
      const toy = await db.toys.get(id);
      if (!toy) return;
      await db.toys.update(id, { ...removeCleaningPatch(toy, day), updatedAt: nowIso(), dirty: 1 });
    });
  },
};
