import type { DefaultValues } from "react-hook-form";
import { z } from "zod";
import { type NewToy, TOY_CATEGORIES, type Toy } from "@/data/types";

/** Chip value for "shared by the household"; stored as petId null. */
export const SHARED_PET = "shared";

const INTERVAL_MSG = "請填 1–365 的整數天數";

/** `today` is a dayKey: the last cleaning may not be in the future. */
export function toyFormSchema(today: string) {
  return z.object({
    name: z.string().trim().min(1, "請填名稱").max(40, "最多 40 字"),
    category: z.enum(TOY_CATEGORIES),
    petId: z.string().min(1, "請選歸屬"),
    favorite: z.boolean(),
    cleaningIntervalDays: z.int({ error: INTERVAL_MSG }).min(1, INTERVAL_MSG).max(365, INTERVAL_MSG).optional(),
    lastCleanedAt: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "請填日期")
      .refine((d) => d <= today, "不能是未來的日期")
      .optional(),
  });
}
export type ToyFormValues = z.infer<ReturnType<typeof toyFormSchema>>;

export const EMPTY_TOY_FORM: DefaultValues<ToyFormValues> = { name: "", category: "other", petId: SHARED_PET, favorite: false };

/** Edit form: cleaning history is edited as a list on the page, not through lastCleanedAt. */
export function toFormValues(toy: Toy): ToyFormValues {
  return { name: toy.name, category: toy.category, petId: toy.petId ?? SHARED_PET, favorite: toy.favorite, cleaningIntervalDays: toy.cleaningIntervalDays };
}

export function toNewToy(v: ToyFormValues, photoId: string | undefined): NewToy {
  return {
    name: v.name.trim(),
    category: v.category,
    petId: v.petId === SHARED_PET ? null : v.petId,
    ...(photoId ? { photoId } : {}),
    favorite: v.favorite,
    ...(v.cleaningIntervalDays !== undefined ? { cleaningIntervalDays: v.cleaningIntervalDays } : {}),
    cleanings: v.lastCleanedAt ? [v.lastCleanedAt] : [],
  };
}

/** Edit patch: undefined removes photoId / cleaningIntervalDays (Dexie update semantics); cleanings and archivedAt are untouched. */
export function toPatch(v: ToyFormValues, photoId: string | undefined): Partial<NewToy> {
  return { name: v.name.trim(), category: v.category, petId: v.petId === SHARED_PET ? null : v.petId, photoId, favorite: v.favorite, cleaningIntervalDays: v.cleaningIntervalDays };
}
