import { differenceInCalendarDays, getDaysInMonth } from "date-fns";
import type { Schedule, Weekday } from "@/data/types";
import { fromDayKey } from "@/domain/time";

/** The "HH:mm" times a schedule fires on the given local day, sorted and unique. */
export function occurrencesOn(schedule: Schedule, dayKey: string): string[] {
  if (!schedule.active) return [];
  if (dayKey < schedule.startDate) return [];
  if (schedule.endDate && dayKey > schedule.endDate) return [];
  const rule = schedule.rule;
  const date = fromDayKey(dayKey);
  switch (rule.kind) {
    case "daily":
      return [...new Set(rule.times)].sort();
    case "weekly":
      return rule.weekdays.includes(date.getDay() as Weekday) ? [rule.time] : [];
    case "monthly":
      return date.getDate() === Math.min(rule.dayOfMonth, getDaysInMonth(date)) ? [rule.time] : [];
    case "interval":
      return differenceInCalendarDays(date, fromDayKey(schedule.startDate)) % rule.everyDays === 0 ? [rule.time] : [];
    case "once":
      return rule.date === dayKey ? [rule.time] : [];
  }
}

/** Stored on the record a ticked todo creates; unique index on records. */
export function occurrenceKey(scheduleId: string, dayKey: string, time: string): string {
  return `${scheduleId}:${dayKey}:${time}`;
}

/** Local day + "HH:mm" -> ISO string (the record's occurredAt). */
export function occurrenceIso(dayKey: string, time: string): string {
  const [h, m] = time.split(":").map(Number);
  const d = fromDayKey(dayKey);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
}
