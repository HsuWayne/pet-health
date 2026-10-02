import { dayKey, fromDayKey } from "@/domain/time";

export interface IsoRange {
  from: string;
  to: string;
}

export const MAX_CUSTOM_DAYS = 366;
export type RangeError = "order" | "tooLong";

function endOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

/** N local calendar days ending on todayKey (YYYY-MM-DD), first to last millisecond. */
export function lastDaysRange(todayKey: string, days: number): IsoRange {
  const end = fromDayKey(todayKey);
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - (days - 1));
  return { from: start.toISOString(), to: endOfDay(end).toISOString() };
}

export function customRange(fromKey: string, toKey: string): IsoRange | { error: RangeError } {
  const start = fromDayKey(fromKey);
  const end = fromDayKey(toKey);
  // A date input accepts typed years the Date type cannot hold; treat those like a wrong order.
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return { error: "order" };
  if (start.getTime() > end.getTime()) return { error: "order" };
  // Rounded: a DST change makes a local day 23 or 25 hours long.
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  if (days > MAX_CUSTOM_DAYS) return { error: "tooLong" };
  return { from: start.toISOString(), to: endOfDay(end).toISOString() };
}

/** "9/14", or "2026/9/14" when the range spans two calendar years. `at` is an ISO string or a dayKey. */
export function dateLabel(at: string, range: IsoRange): string {
  const d = at.length === 10 ? fromDayKey(at) : new Date(at);
  const md = `${d.getMonth() + 1}/${d.getDate()}`;
  const spansYears = new Date(range.from).getFullYear() !== new Date(range.to).getFullYear();
  return spansYears ? `${d.getFullYear()}/${md}` : md;
}

export function exportFileName(petName: string, range: IsoRange): string {
  const safe = petName.replace(/[\\/:*?"<>|]/g, "_");
  const compact = (iso: string) => dayKey(iso).replaceAll("-", "");
  return `${safe}-報告-${compact(range.from)}_${compact(range.to)}.png`;
}
