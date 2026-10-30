import { addDays, differenceInCalendarDays } from "date-fns";
import type { Toy } from "@/data/types";
import { dayKey, fromDayKey } from "@/domain/time";

export const MAX_CLEANINGS = 50;

export interface CleaningStatus {
  /** cleanings[0], or null when never cleaned. */
  lastCleaned: string | null;
  /** Baseline (last cleaning, else creation day) + cleaningIntervalDays. */
  dueDay: string;
  /** dueDay − today in calendar days; negative = overdue. */
  daysUntilDue: number;
  /** today >= dueDay. */
  needsClean: boolean;
}

/** null when the toy has no interval or is archived. */
export function cleaningStatus(toy: Toy, today: string): CleaningStatus | null {
  if (!toy.cleaningIntervalDays || toy.archivedAt) return null;
  const lastCleaned = toy.cleanings[0] ?? null;
  const baseline = lastCleaned ?? dayKey(toy.createdAt);
  const dueDay = dayKey(addDays(fromDayKey(baseline), toy.cleaningIntervalDays));
  const daysUntilDue = differenceInCalendarDays(fromDayKey(dueDay), fromDayKey(today));
  return { lastCleaned, dueDay, daysUntilDue, needsClean: daysUntilDue <= 0 };
}

const newestFirst = (days: string[]) => [...days].sort().reverse();

/** Today once, newest first, capped: cleaning twice on one day is one cleaning. */
export function markCleanedPatch(toy: Toy, today: string): { cleanings: string[] } {
  return { cleanings: newestFirst([today, ...toy.cleanings.filter((d) => d !== today)]).slice(0, MAX_CLEANINGS) };
}

export function removeCleaningPatch(toy: Toy, day: string): { cleanings: string[] } {
  return { cleanings: toy.cleanings.filter((d) => d !== day) };
}

export function cleaningText(status: CleaningStatus | null): string {
  if (!status) return "不提醒";
  if (status.daysUntilDue > 0) return `${status.daysUntilDue} 天後要洗`;
  if (status.daysUntilDue === 0) return "今天要洗";
  return `已過 ${-status.daysUntilDue} 天沒洗`;
}

/** "上次 M/D" or "還沒洗過". */
export function lastCleanedText(status: CleaningStatus): string {
  if (!status.lastCleaned) return "還沒洗過";
  const d = fromDayKey(status.lastCleaned);
  return `上次 ${d.getMonth() + 1}/${d.getDate()}`;
}
