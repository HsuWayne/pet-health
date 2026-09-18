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
