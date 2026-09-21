import type { Species } from "@/data/types";
import { defaultQuickTypes } from "./pet";

/** Stored under SETTING_KEYS.quickRecordTypes. */
export type QuickTypeSettings = Partial<Record<Species, string[]>>;

function storedList(stored: unknown, species: Species): string[] | undefined {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return undefined;
  const list = (stored as Record<string, unknown>)[species];
  if (!Array.isArray(list)) return undefined;
  return list.filter((x): x is string => typeof x === "string");
}

/** The quick-record codes for a species: the user's list if stored, else the defaults; unknown codes dropped. */
export function resolveQuickTypes(stored: unknown, species: Species, known: string[]): string[] {
  const list = storedList(stored, species) ?? defaultQuickTypes(species);
  return list.filter((code) => known.includes(code));
}
