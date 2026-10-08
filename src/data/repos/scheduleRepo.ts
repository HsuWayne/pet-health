import { db } from "@/data/db";
import { inventoryRepo } from "@/data/repos/inventoryRepo";
import type { NewSchedule, Schedule } from "@/data/types";
import { dayKey, nowIso } from "@/domain/time";

function alive(s: Schedule): boolean {
  return !s.deletedAt;
}

/** True when the patch changes when the schedule fires, which is what inventory consumption is derived from. */
function rateChanges(before: Schedule, patch: Partial<NewSchedule>): boolean {
  if (patch.active !== undefined && patch.active !== before.active) return true;
  if (patch.rule !== undefined && JSON.stringify(patch.rule) !== JSON.stringify(before.rule)) return true;
  if ("startDate" in patch && patch.startDate !== before.startDate) return true;
  if ("endDate" in patch && patch.endDate !== before.endDate) return true;
  return false;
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
  /**
   * Keys set to undefined are removed from the row (Dexie update semantics). A change to how often
   * the schedule fires (active, rule, start/end) first freezes linked inventory at today's estimate,
   * so a paused schedule consumes nothing and a new rate never applies retroactively.
   */
  async update(id: string, patch: Partial<NewSchedule>): Promise<void> {
    await db.transaction("rw", [db.schedules, db.inventory], async () => {
      const before = await db.schedules.get(id);
      if (before && rateChanges(before, patch)) {
        const schedules = (await db.schedules.toArray()).filter(alive);
        await inventoryRepo.rebaselineForSchedule(id, schedules, dayKey(new Date()));
      }
      await db.schedules.update(id, { ...patch, updatedAt: nowIso(), dirty: 1 });
    });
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
