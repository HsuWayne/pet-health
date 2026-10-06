import { db } from "@/data/db";
import { inventoryRepo } from "@/data/repos/inventoryRepo";
import type { NewSchedule, Schedule } from "@/data/types";
import { nowIso } from "@/domain/time";

function alive(s: Schedule): boolean {
  return !s.deletedAt;
}

function byCreated(a: Schedule, b: Schedule): number {
  return a.createdAt.localeCompare(b.createdAt);
}

async function rows(petId: string | null): Promise<Schedule[]> {
  return petId === null ? db.schedules.toArray() : db.schedules.where("petId").equals(petId).toArray();
}

export const scheduleRepo = {
  async add(input: NewSchedule): Promise<Schedule> {
    const now = nowIso();
    const schedule: Schedule = { ...input, id: crypto.randomUUID(), createdAt: now, updatedAt: now, dirty: 1 };
    await db.schedules.add(schedule);
    return schedule;
  },
  /** Keys set to undefined are removed from the row (Dexie update semantics). */
  async update(id: string, patch: Partial<NewSchedule>): Promise<void> {
    await db.schedules.update(id, { ...patch, updatedAt: nowIso(), dirty: 1 });
  },
  /** Also drops the schedule from every inventory item that consumes it (an item left with no links goes too). */
  async softDelete(id: string): Promise<void> {
    const now = nowIso();
    await db.transaction("rw", [db.schedules, db.inventory], async () => {
      await db.schedules.update(id, { deletedAt: now, updatedAt: now, dirty: 1 });
      await inventoryRepo.unlinkSchedule(id);
    });
  },
  get(id: string): Promise<Schedule | undefined> {
    return db.schedules.get(id);
  },
  async listActive(petId: string | null): Promise<Schedule[]> {
    return (await rows(petId)).filter((s) => alive(s) && s.active).sort(byCreated);
  },
  async listAll(petId: string | null): Promise<Schedule[]> {
    return (await rows(petId)).filter(alive).sort(byCreated);
  },
};
