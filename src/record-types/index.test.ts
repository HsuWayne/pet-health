import { describe, expect, it } from "vitest";
import { getRecordType, listRecordTypes } from "@/record-types";

describe("record type index", () => {
  it("registers the 12 M1 types in display order", () => {
    expect(listRecordTypes().map((d) => d.code)).toEqual([
      "feeding", "water", "weight", "poop", "pee", "litter_clean", "grooming", "medication", "skin", "outing", "vet_visit", "note",
    ]);
  });

  it("filters by species", () => {
    const cat = listRecordTypes("cat").map((d) => d.code);
    const dog = listRecordTypes("dog").map((d) => d.code);
    expect(cat).toContain("litter_clean");
    expect(cat).not.toContain("outing");
    expect(dog).toContain("outing");
    expect(dog).not.toContain("litter_clean");
  });

  it("every type has a valid defaultPayload (after formDefaults are ignored)", () => {
    for (const d of listRecordTypes()) {
      expect(d.payloadSchema.safeParse(d.defaultPayload).success, d.code).toBe(true);
    }
    expect(getRecordType("note")?.noteRequired).toBe(true);
  });
});
