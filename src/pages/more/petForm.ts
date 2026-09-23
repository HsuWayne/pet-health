import { z } from "zod";
import type { NewPet, Pet, PhotoFocus } from "@/data/types";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayOrEmpty = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "日期格式錯誤");
const optText = (max: number) => z.string().trim().max(max, `最多 ${max} 字`);

export const petFormSchema = z.object({
  name: z.string().trim().min(1, "請填名字").max(30, "最多 30 字"),
  species: z.enum(["dog", "cat"]),
  sex: z.enum(["male", "female", "unknown"]),
  breed: optText(40),
  birthday: dayOrEmpty,
  homecomingDate: dayOrEmpty,
  neutered: z.boolean(),
  chipNumber: optText(30),
  chipBrand: optText(30),
  chipRegisteredAt: dayOrEmpty,
  chipRegisteredBy: optText(40),
  motherChipNumber: optText(30),
  motherBreed: optText(40),
  motherBirthYear: z.int().min(1990).max(2100).optional(),
  motherLitterNo: z.int().min(1).max(30).optional(),
  anniversaries: z.array(
    z.object({
      id: z.string(),
      name: z.string().trim().min(1, "請填名稱").max(20, "最多 20 字"),
      date: z.string().regex(DAY, "請選日期"),
      remind: z.boolean(),
    }),
  ),
  chipHistory: z.array(
    z.object({
      date: z.string().regex(DAY, "請選日期"),
      event: z.string().trim().min(1, "請填事件").max(40, "最多 40 字"),
      note: optText(80),
    }),
  ),
});
export type PetFormValues = z.infer<typeof petFormSchema>;

export const EMPTY_PET_FORM: PetFormValues = {
  name: "",
  species: "dog",
  sex: "unknown",
  breed: "",
  birthday: "",
  homecomingDate: "",
  neutered: false,
  chipNumber: "",
  chipBrand: "",
  chipRegisteredAt: "",
  chipRegisteredBy: "",
  motherChipNumber: "",
  motherBreed: "",
  motherBirthYear: undefined,
  motherLitterNo: undefined,
  anniversaries: [],
  chipHistory: [],
};

const blank = (s: string | undefined): string | undefined => (s ? s : undefined);

/** Drop keys whose value is undefined so nothing but real data is stored. */
function compact<T extends object>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

export function toFormValues(pet: Pet): PetFormValues {
  return {
    name: pet.name,
    species: pet.species,
    sex: pet.sex,
    breed: pet.breed ?? "",
    birthday: pet.birthday ?? "",
    homecomingDate: pet.homecomingDate ?? "",
    neutered: pet.neutered ?? false,
    chipNumber: pet.chip?.number ?? "",
    chipBrand: pet.chip?.brand ?? "",
    chipRegisteredAt: pet.chip?.registeredAt ?? "",
    chipRegisteredBy: pet.chip?.registeredBy ?? "",
    motherChipNumber: pet.mother?.chipNumber ?? "",
    motherBreed: pet.mother?.breed ?? "",
    motherBirthYear: pet.mother?.birthYear,
    motherLitterNo: pet.mother?.litterNo,
    anniversaries: pet.anniversaries.map((a) => ({ id: a.id, name: a.name, date: a.date, remind: a.remind })),
    chipHistory: pet.chipHistory.map((h) => ({ date: h.date, event: h.event, note: h.note ?? "" })),
  };
}

export function toPetInput(v: PetFormValues, photoId: string | undefined, photoFocus?: PhotoFocus): NewPet {
  const chip = v.chipNumber
    ? compact({ number: v.chipNumber, brand: blank(v.chipBrand), registeredAt: blank(v.chipRegisteredAt), registeredBy: blank(v.chipRegisteredBy) })
    : undefined;
  const motherFields = compact({ chipNumber: blank(v.motherChipNumber), breed: blank(v.motherBreed), birthYear: v.motherBirthYear, litterNo: v.motherLitterNo });
  const mother = Object.keys(motherFields).length > 0 ? motherFields : undefined;
  return compact({
    name: v.name,
    species: v.species,
    sex: v.sex,
    breed: blank(v.breed),
    birthday: blank(v.birthday),
    homecomingDate: blank(v.homecomingDate),
    neutered: v.neutered,
    photoId,
    // A focus without a photo would linger and be applied to the next one.
    photoFocus: photoId ? photoFocus : undefined,
    chip,
    mother,
    // M1 has no icon picker; every custom anniversary uses the cake icon.
    anniversaries: v.anniversaries.map((a) => ({ id: a.id, name: a.name, icon: "Cake", date: a.date, remind: a.remind })),
    chipHistory: v.chipHistory.map((h) => compact({ date: h.date, event: h.event, note: blank(h.note) })),
  });
}

/**
 * Patch for an edit: every optional key is listed so Dexie's `update` deletes the ones
 * the form left empty (`Table.update` removes a key whose value is `undefined`).
 */
export function toPetPatch(v: PetFormValues, photoId: string | undefined, photoFocus?: PhotoFocus): Partial<NewPet> {
  const cleared: Partial<NewPet> = {
    photoId: undefined,
    photoFocus: undefined,
    birthday: undefined,
    homecomingDate: undefined,
    breed: undefined,
    neutered: undefined,
    chip: undefined,
    mother: undefined,
  };
  return { ...cleared, ...toPetInput(v, photoId, photoFocus) };
}
