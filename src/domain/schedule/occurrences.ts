import { differenceInCalendarDays, getDaysInMonth } from "date-fns";
import type { Schedule, Weekday } from "@/data/types";
import { dayKey, fromDayKey } from "@/domain/time";

/** The first day on or after startDate that is `dayOfMonth`, or the month's last day when the month is shorter. */
export function firstMonthly(startDate: string, dayOfMonth: number): string {
  const start = fromDayKey(startDate);
  for (let m = 0; m < 2; m++) {
    const first = new Date(start.getFullYear(), start.getMonth() + m, 1);
    const d = new Date(first.getFullYear(), first.getMonth(), Math.min(dayOfMonth, getDaysInMonth(first)));
    if (d >= start) return dayKey(d);
  }
  return startDate;
}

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
    case "monthly": {
      if (date.getDate() !== Math.min(rule.dayOfMonth, getDaysInMonth(date))) return [];
      const every = rule.everyMonths ?? 1;
      if (every > 1) {
        const first = fromDayKey(firstMonthly(schedule.startDate, rule.dayOfMonth));
        const months = (date.getFullYear() - first.getFullYear()) * 12 + date.getMonth() - first.getMonth();
        if (months % every !== 0) return [];
      }
      return [rule.time];
    }
    case "interval":
      return differenceInCalendarDays(date, fromDayKey(schedule.startDate)) % rule.everyDays === 0 ? [rule.time] : [];
    case "once":
      return rule.date === dayKey ? [rule.time] : [];
  }
}

/** True when the schedule can no longer fire on or after `today`: past its end date, or a one-off in the past. */
export function scheduleEnded(schedule: Schedule, today: string): boolean {
  if (schedule.endDate && schedule.endDate < today) return true;
  return schedule.rule.kind === "once" && schedule.rule.date < today;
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
