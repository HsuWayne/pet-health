import type { PetRecord } from "@/data/types";
import type { Category } from "@/record-types/types";
import { dayKey, dayRangeIso, fromDayKey } from "./time";

export interface MonthCell {
  key: string;
  day: number;
  inMonth: boolean;
}

/** 6 weeks x 7 days, Sunday first, covering the given month (1-12). */
export function monthGrid(year: number, month: number): MonthCell[] {
  const first = new Date(year, month - 1, 1);
  const start = new Date(year, month - 1, 1 - first.getDay());
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    return { key: dayKey(d), day: d.getDate(), inMonth: d.getMonth() === month - 1 };
  });
}

export function monthRange(year: number, month: number): { from: string; to: string } {
  const cells = monthGrid(year, month);
  return { from: dayRangeIso(cells[0].key).from, to: dayRangeIso(cells[41].key).to };
}

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const d = new Date(year, month - 1 + delta, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

export function monthTitle(year: number, month: number): string {
  return `${year} 年 ${month} 月`;
}

export function groupByDay<T extends { occurredAt: string }>(records: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of records) {
    const key = dayKey(r.occurredAt);
    const list = map.get(key);
    if (list) list.push(r);
    else map.set(key, [r]);
  }
  return map;
}

/** Distinct categories per day in first-seen order, at most `max`. Unknown types are skipped. */
export function categoryDots(records: PetRecord[], categoryOf: (type: string) => Category | undefined, max = 4): Map<string, Category[]> {
  const map = new Map<string, Category[]>();
  for (const r of records) {
    const cat = categoryOf(r.type);
    if (!cat) continue;
    const key = dayKey(r.occurredAt);
    const list = map.get(key) ?? [];
    if (!list.includes(cat) && list.length < max) list.push(cat);
    map.set(key, list);
  }
  return map;
}

const WEEKDAY = ["日", "一", "二", "三", "四", "五", "六"];

export function dayHeading(key: string, today: Date): string {
  const d = fromDayKey(key);
  const base = `${d.getMonth() + 1}月${d.getDate()}日 週${WEEKDAY[d.getDay()]}`;
  const todayKey = dayKey(today);
  if (key === todayKey) return `今天 · ${base}`;
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (key === dayKey(yesterday)) return `昨天 · ${base}`;
  return base;
}
