export function nowIso(): string {
  return new Date().toISOString();
}

function toDate(input: string | Date): Date {
  return input instanceof Date ? input : new Date(input);
}

export function dayKey(input: string | Date): string {
  const d = toDate(input);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function isSameLocalDay(a: string | Date, b: string | Date): boolean {
  return dayKey(a) === dayKey(b);
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** ISO string -> value for <input type="datetime-local"> in local time (YYYY-MM-DDTHH:mm). */
export function toLocalInputValue(iso: string): string {
  const d = new Date(iso);
  return `${dayKey(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** datetime-local value (local time) -> ISO string. */
export function fromLocalInputValue(value: string): string {
  return new Date(value).toISOString();
}

/** YYYY-MM-DD -> local midnight Date (avoids the UTC parsing of new Date("YYYY-MM-DD")). */
export function fromDayKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function dayRangeIso(key: string): { from: string; to: string } {
  const start = fromDayKey(key);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 23, 59, 59, 999);
  return { from: start.toISOString(), to: end.toISOString() };
}

/** month is 1-12. Local calendar month, first to last millisecond. */
export function monthRangeIso(year: number, month: number): { from: string; to: string } {
  const start = new Date(year, month - 1, 1);
  const end = new Date(year, month, 0, 23, 59, 59, 999);
  return { from: start.toISOString(), to: end.toISOString() };
}

export function yearRangeIso(year: number): { from: string; to: string } {
  return { from: new Date(year, 0, 1).toISOString(), to: new Date(year, 11, 31, 23, 59, 59, 999).toISOString() };
}

/** "45 分鐘" / "1 小時 20 分" / "1 小時"; empty string when end is not after start. */
export function durationText(startIso: string, endIso: string): string {
  const minutes = Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60_000);
  if (minutes <= 0) return "";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} 分鐘`;
  return m === 0 ? `${h} 小時` : `${h} 小時 ${m} 分`;
}

/** Local wall-clock time "HH:mm". */
export function timeLabel(iso: string): string {
  const d = new Date(iso);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Local wall-clock "HH:mm" of a Date, the shape schedule times use. */
export function timeKey(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Milliseconds from `now` to the next local midnight (at least 1 s so a timer never fires in a tight loop). */
export function msUntilNextMidnight(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return Math.max(1000, next.getTime() - now.getTime());
}
