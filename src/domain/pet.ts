import { differenceInCalendarDays, differenceInMonths, differenceInYears } from "date-fns";
import type { Pet, Sex, Species } from "@/data/types";
import { fromDayKey } from "./time";

export const ALL_PETS = "all";

export const SPECIES_LABEL: Record<Species, string> = { dog: "狗", cat: "貓" };
export const SEX_LABEL: Record<Sex, string> = { male: "公", female: "母", unknown: "未知" };

/** "12 天" / "5 個月" / "2 歲" / "2 歲 3 個月"; null when unknown or in the future. */
export function ageText(birthday: string | undefined, today: Date): string | null {
  if (!birthday) return null;
  const born = fromDayKey(birthday);
  if (born > today) return null;
  const years = differenceInYears(today, born);
  const months = differenceInMonths(today, born) - years * 12;
  if (years === 0 && months === 0) return `${differenceInCalendarDays(today, born)} 天`;
  if (years === 0) return `${months} 個月`;
  return months === 0 ? `${years} 歲` : `${years} 歲 ${months} 個月`;
}

export function daysSince(dateKey: string, today: Date): number {
  return differenceInCalendarDays(today, fromDayKey(dateKey));
}

/** Days until the next month/day occurrence of dateKey. Feb 29 counts as Mar 1 in non-leap years. */
export function daysUntilAnniversary(dateKey: string, today: Date): number {
  const d = fromDayKey(dateKey);
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let next = new Date(today.getFullYear(), d.getMonth(), d.getDate());
  if (next < todayStart) next = new Date(today.getFullYear() + 1, d.getMonth(), d.getDate());
  return differenceInCalendarDays(next, todayStart);
}

/** Which pet the UI should show: the stored choice if still valid, else the first active pet. */
export function resolveSelection(pets: Pet[], stored: string | null): string {
  if (stored === ALL_PETS && pets.length > 1) return ALL_PETS;
  if (stored && pets.some((p) => p.id === stored)) return stored;
  return pets[0]?.id ?? "";
}

export function defaultQuickTypes(species: Species): string[] {
  return species === "cat" ? ["feeding", "water", "litter_clean", "poop", "pee"] : ["feeding", "water", "poop", "pee", "outing"];
}
