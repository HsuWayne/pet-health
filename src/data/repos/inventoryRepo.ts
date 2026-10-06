import { db } from "@/data/db";
import type { InventoryItem, NewInventoryItem } from "@/data/types";
import { nowIso } from "@/domain/time";

function alive(i: InventoryItem): boolean {
  return !i.deletedAt;
}

function byCreated(a: InventoryItem, b: InventoryItem): number {
  return a.createdAt.localeCompare(b.createdAt);
}

export const inventoryRepo = {
  async add(input: NewInventoryItem): Promise<InventoryItem> {
    const now = nowIso();
    const item: InventoryItem = { ...input, id: crypto.randomUUID(), createdAt: now, updatedAt: now, dirty: 1 };
    await db.inventory.add(item);
    return item;
  },
  /** Keys set to undefined are removed from the row (Dexie update semantics). */
  async update(id: string, patch: Partial<NewInventoryItem>): Promise<void> {
    await db.inventory.update(id, { ...patch, updatedAt: nowIso(), dirty: 1 });
  },
  async softDelete(id: string): Promise<void> {
    const now = nowIso();
    await db.inventory.update(id, { deletedAt: now, updatedAt: now, dirty: 1 });
  },
  get(id: string): Promise<InventoryItem | undefined> {
    return db.inventory.get(id);
  },
  async listActive(): Promise<InventoryItem[]> {
    return (await db.inventory.toArray()).filter(alive).sort(byCreated);
  },
  /** Drops every link to the schedule; an item left without links is soft-deleted. Joins the caller's transaction when there is one. */
  async unlinkSchedule(scheduleId: string): Promise<void> {
    const now = nowIso();
    for (const item of (await db.inventory.toArray()).filter(alive)) {
      if (!item.links.some((l) => l.scheduleId === scheduleId)) continue;
      const links = item.links.filter((l) => l.scheduleId !== scheduleId);
      await db.inventory.update(item.id, links.length > 0 ? { links, updatedAt: now, dirty: 1 } : { deletedAt: now, updatedAt: now, dirty: 1 });
    }
  },
};
