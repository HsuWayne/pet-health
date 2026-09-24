import { describe, expect, it } from "vitest";
import type { Pet } from "@/data/types";
import { EMPTY_PET_FORM, type PetFormValues, petFormSchema, toFormValues, toPetInput, toPetPatch } from "@/pages/more/petForm";

describe("pet form mapping", () => {
  it("maps a minimal form to a NewPet without empty strings", () => {
    const input = toPetInput({ ...EMPTY_PET_FORM, name: "小黑", species: "dog", sex: "male" }, undefined);
    expect(input).toEqual({ name: "小黑", species: "dog", sex: "male", neutered: false, chipHistory: [], anniversaries: [] });
  });

  it("maps chip, mother, anniversaries and photo", () => {
    const input = toPetInput(
      {
        ...EMPTY_PET_FORM,
        name: "咪咪",
        species: "cat",
        birthday: "2024-05-01",
        chipNumber: "900123",
        chipBrand: "AVID",
        motherBreed: "米克斯",
        motherBirthYear: 2020,
        anniversaries: [{ id: "a1", name: "結紮日", date: "2025-03-03", remind: true }],
        chipHistory: [{ date: "2024-06-01", event: "植入", note: "" }],
      },
      "photo-1",
    );
    expect(input.photoId).toBe("photo-1");
    expect(input.chip).toEqual({ number: "900123", brand: "AVID" });
    expect(input.mother).toEqual({ breed: "米克斯", birthYear: 2020 });
    expect(input.anniversaries).toEqual([{ id: "a1", name: "結紮日", icon: "Cake", date: "2025-03-03", remind: true }]);
    expect(input.chipHistory).toEqual([{ date: "2024-06-01", event: "植入" }]);
  });

  it("round-trips a pet through the form", () => {
    const pet: Pet = {
      id: "p", name: "小黑", species: "dog", sex: "female", breed: "柴犬", birthday: "2020-01-02", homecomingDate: "2020-03-04", neutered: true,
      chip: { number: "1", registeredAt: "2020-04-05" }, mother: { litterNo: 3 },
      anniversaries: [{ id: "a", name: "x", icon: "Cake", date: "2021-01-01", remind: false }], chipHistory: [],
      createdAt: "", updatedAt: "",
      dirty: 0,
    };
    const values = toFormValues(pet);
    expect(petFormSchema.safeParse(values).success).toBe(true);
    expect(toPetInput(values, pet.photoId)).toEqual({
      name: "小黑", species: "dog", sex: "female", breed: "柴犬", birthday: "2020-01-02", homecomingDate: "2020-03-04", neutered: true,
      chip: { number: "1", registeredAt: "2020-04-05" }, mother: { litterNo: 3 },
      anniversaries: pet.anniversaries, chipHistory: [],
    });
  });

  it("toPetPatch keeps cleared optional fields as undefined keys so an edit erases them", () => {
    const values: PetFormValues = { ...EMPTY_PET_FORM, name: "小黑", breed: "" };
    const input = toPetInput(values, undefined);
    expect(Object.hasOwn(input, "breed")).toBe(false);

    const patch = toPetPatch(values, undefined);
    for (const key of ["photoId", "photoFocus", "birthday", "homecomingDate", "breed", "chip", "mother"] as const) {
      expect(Object.hasOwn(patch, key)).toBe(true);
      expect(patch[key]).toBeUndefined();
    }
    expect(patch.name).toBe("小黑");
    expect(patch.neutered).toBe(false);
    // A focus is only kept when a photo is kept.
    expect(toPetPatch(values, undefined, { x: 0.2, y: 0.3, scale: 2 }).photoFocus).toBeUndefined();
    expect(toPetPatch(values, "photo-1", { x: 0.2, y: 0.3, scale: 2 }).photoFocus).toEqual({ x: 0.2, y: 0.3, scale: 2 });
  });

  it("schema rejects an empty name and a bad date", () => {
    expect(petFormSchema.safeParse({ ...EMPTY_PET_FORM, name: "" }).success).toBe(false);
    expect(petFormSchema.safeParse({ ...EMPTY_PET_FORM, name: "a", birthday: "2020/01/01" }).success).toBe(false);
  });
});
