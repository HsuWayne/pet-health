import type { PetRecord } from "@/data/types";
import { dayKey } from "@/domain/time";
import type { IsoRange } from "./range";

export interface NewFood {
  name: string;
  /** occurredAt of the first record of this food. */
  date: string;
}

/** Grouping key of a food or medication name: outer spaces and letter case do not matter. */
export function foodKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Foods whose first record ever (in the whole feeding history) falls inside the range.
 * Without any feeding record before the range there is no baseline, so nothing is new.
 */
export function findNewFoods(feedingHistory: PetRecord[], range: IsoRange): NewFood[] {
  const first = new Map<string, NewFood>();
  let hasBaseline = false;
  for (const r of feedingHistory) {
    if (r.deletedAt || r.type !== "feeding") continue;
    const food = (r.payload ?? {}).food;
    if (typeof food !== "string" || !food.trim()) continue;
    if (r.occurredAt < range.from) hasBaseline = true;
    const key = foodKey(food);
    const seen = first.get(key);
    if (!seen || r.occurredAt < seen.date) first.set(key, { name: food.trim(), date: r.occurredAt });
  }
  if (!hasBaseline) return [];
  return [...first.values()].filter((f) => f.date >= range.from && f.date <= range.to).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** One chart marker per day; foods first eaten on the same day share its number. Input is oldest first. */
export function foodMarkers(newFoods: NewFood[]): { markers: { at: string; label: string }[]; numbered: (NewFood & { no: number })[] } {
  const days: string[] = [];
  const markers: { at: string; label: string }[] = [];
  const numbered = newFoods.map((f) => {
    const day = dayKey(f.date);
    let index = days.indexOf(day);
    if (index === -1) {
      index = days.push(day) - 1;
      markers.push({ at: f.date, label: String(index + 1) });
    }
    return { ...f, no: index + 1 };
  });
  return { markers, numbered };
}
