import { describe, expect, it } from "vitest";
import { resolveQuickTypes } from "@/domain/quickRecord";

const known = ["feeding", "water", "weight", "poop", "pee", "litter_clean", "medication", "skin", "outing", "vet_visit", "note"];

describe("resolveQuickTypes", () => {
  it("uses species defaults when nothing is stored", () => {
    expect(resolveQuickTypes(null, "dog", known)).toEqual(["feeding", "water", "poop", "pee", "outing"]);
    expect(resolveQuickTypes(undefined, "cat", known)).toEqual(["feeding", "water", "litter_clean", "poop", "pee"]);
  });

  it("uses the stored list for that species and drops unknown codes", () => {
    const stored = { dog: ["weight", "ghost", "water"], cat: ["note"] };
    expect(resolveQuickTypes(stored, "dog", known)).toEqual(["weight", "water"]);
    expect(resolveQuickTypes(stored, "cat", known)).toEqual(["note"]);
  });

  it("falls back to defaults when the stored shape is malformed", () => {
    expect(resolveQuickTypes({ dog: "water" }, "dog", known)).toEqual(["feeding", "water", "poop", "pee", "outing"]);
    expect(resolveQuickTypes(["water"], "dog", known)).toEqual(["feeding", "water", "poop", "pee", "outing"]);
  });

  it("allows an empty list when the user unticked everything", () => {
    expect(resolveQuickTypes({ dog: [] }, "dog", known)).toEqual([]);
  });
});
