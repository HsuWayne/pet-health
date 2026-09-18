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
