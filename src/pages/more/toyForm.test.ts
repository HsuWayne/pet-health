import { describe, expect, it } from "vitest";
import type { Toy } from "@/data/types";
import { EMPTY_TOY_FORM, SHARED_PET, type ToyFormValues, toFormValues, toNewToy, toPatch, toyFormSchema } from "@/pages/more/toyForm";

const today = "2026-10-30";
const valid: ToyFormValues = { name: " 繩結球 ", category: "rope", petId: "p1", favorite: true, cleaningIntervalDays: 7, lastCleanedAt: "2026-10-20" };
const toy: Toy = { id: "t1", name: "繩結球", category: "rope", petId: null, photoId: "ph", favorite: false, cleaningIntervalDays: 7, cleanings: ["2026-10-20"], createdAt: "", updatedAt: "", dirty: 0 };

describe("toyFormSchema", () => {
  const schema = toyFormSchema(today);
  it("accepts a filled form and one without interval or last cleaning", () => {
    expect(schema.safeParse(valid).success).toBe(true);
    expect(schema.safeParse({ ...valid, cleaningIntervalDays: undefined, lastCleanedAt: undefined }).success).toBe(true);
  });
  it("rejects an empty or long name, a bad interval and a future last cleaning", () => {
    expect(schema.safeParse({ ...valid, name: " " }).success).toBe(false);
    expect(schema.safeParse({ ...valid, name: "x".repeat(41) }).success).toBe(false);
    for (const bad of [0, 1.5, 366]) {
      const r = schema.safeParse({ ...valid, cleaningIntervalDays: bad });
      expect(r.success).toBe(false);
      if (!r.success) expect(r.error.issues[0]).toMatchObject({ path: ["cleaningIntervalDays"], message: "請填 1–365 的整數天數" });
    }
    const future = schema.safeParse({ ...valid, lastCleanedAt: "2026-10-31" });
    expect(future.success).toBe(false);
    if (!future.success) expect(future.error.issues[0]).toMatchObject({ path: ["lastCleanedAt"], message: "不能是未來的日期" });
  });
});

describe("conversions", () => {
  it("EMPTY_TOY_FORM is shared, not favorite, other category", () => {
    expect(EMPTY_TOY_FORM).toEqual({ name: "", category: "other", petId: SHARED_PET, favorite: false });
  });
  it("toFormValues maps null petId to the shared chip and never carries lastCleanedAt", () => {
    expect(toFormValues(toy)).toEqual({ name: "繩結球", category: "rope", petId: SHARED_PET, favorite: false, cleaningIntervalDays: 7 });
  });
  it("toNewToy trims, maps shared to null, seeds cleanings from lastCleanedAt", () => {
    expect(toNewToy(valid, "ph")).toEqual({ name: "繩結球", category: "rope", petId: "p1", photoId: "ph", favorite: true, cleaningIntervalDays: 7, cleanings: ["2026-10-20"] });
    expect(toNewToy({ ...valid, petId: SHARED_PET, lastCleanedAt: undefined }, undefined)).toMatchObject({ petId: null, cleanings: [] });
    expect(toNewToy({ ...valid, lastCleanedAt: undefined }, undefined)).not.toHaveProperty("photoId");
  });
  it("toPatch leaves cleanings alone and clears optionals with undefined", () => {
    const p = toPatch({ ...valid, cleaningIntervalDays: undefined }, undefined);
    expect(p).not.toHaveProperty("cleanings");
    expect(p).toEqual({ name: "繩結球", category: "rope", petId: "p1", photoId: undefined, favorite: true, cleaningIntervalDays: undefined });
  });
});
