import { addDays, differenceInCalendarDays } from "date-fns";
import type { InventoryItem, Schedule, ScheduleRule } from "@/data/types";
import { scheduleEnded } from "@/domain/schedule/occurrences";
import { dayKey, fromDayKey } from "@/domain/time";

/** Average occurrences per day of a rule; a month counts as 30 days. */
export function dailyOccurrences(rule: ScheduleRule): number {
  switch (rule.kind) {
    case "daily":
      return rule.times.length;
    case "weekly":
      return rule.weekdays.length / 7;
    case "interval":
      return 1 / rule.everyDays;
    case "monthly":
      return 1 / (30 * (rule.everyMonths ?? 1));
    case "once":
      return 0;
  }
}

/** A schedule consumes stock while it exists, is active, is not soft-deleted, has started and has not ended. */
export function usableSchedule(schedule: Schedule | undefined, today: string): schedule is Schedule {
  return schedule !== undefined && schedule.active && !schedule.deletedAt && schedule.startDate <= today && !scheduleEnded(schedule, today);
}

export interface InventoryEstimate {
  /** Sum over usable links of qtyPerEvent × dailyOccurrences. */
  dailyUse: number;
  /** max(0, stockQty − dailyUse × days since stockAt). */
  remaining: number;
  /** Whole days until run-out; Infinity when nothing consumes the item (dailyUse 0). */
  daysLeft: number;
  /** today + daysLeft, or null when daysLeft is Infinity. */
  runOutDay: string | null;
  /** runOutDay − leadDays, or null when daysLeft is Infinity. */
  buyBy: string | null;
  /** today >= buyBy. */
  needsRestock: boolean;
}

/** null when none of the item's linked schedules is usable. `schedules` may hold every schedule; links match by id. */
export function estimateInventory(item: InventoryItem, schedules: Schedule[], today: string): InventoryEstimate | null {
  const byId = new Map(schedules.map((s) => [s.id, s]));
  let dailyUse = 0;
  let usable = false;
  for (const link of item.links) {
    const s = byId.get(link.scheduleId);
    if (!usableSchedule(s, today)) continue;
    usable = true;
    dailyUse += link.qtyPerEvent * dailyOccurrences(s.rule);
  }
  if (!usable) return null;
  // A stockAt after today (clock set back) counts as day zero rather than growing the stock.
  const elapsed = Math.max(0, differenceInCalendarDays(fromDayKey(today), fromDayKey(item.stockAt)));
  const remaining = Math.max(0, item.stockQty - dailyUse * elapsed);
  if (dailyUse === 0) return { dailyUse, remaining, daysLeft: Infinity, runOutDay: null, buyBy: null, needsRestock: false };
  const daysLeft = Math.floor(remaining / dailyUse);
  const runOut = addDays(fromDayKey(today), daysLeft);
  const buyBy = dayKey(addDays(runOut, -item.leadDays));
  return { dailyUse, remaining, daysLeft, runOutDay: dayKey(runOut), buyBy, needsRestock: today >= buyBy };
}

/** Distinct pet ids of the item's linked schedules (usable or not), in link order. */
export function linkedPetIds(item: InventoryItem, schedules: Schedule[]): string[] {
  const byId = new Map(schedules.map((s) => [s.id, s]));
  const out: string[] = [];
  for (const link of item.links) {
    const s = byId.get(link.scheduleId);
    if (s && !out.includes(s.petId)) out.push(s.petId);
  }
  return out;
}
