import { describe, expect, it } from "vitest";
import type { Pet } from "@/data/types";
import { ALL_PETS, ageText, daysSince, daysUntilAnniversary, defaultQuickTypes, resolveSelection } from "@/domain/pet";

const today = new Date(2026, 8, 17); // 2026-09-17 local

function pet(id: string): Pet {
  return { id, name: id, species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], createdAt: "", updatedAt: "", dirty: 0 };
}

describe("pet domain", () => {
  it("ageText in days, months, years", () => {
    expect(ageText(undefined, today)).toBeNull();
    expect(ageText("2026-09-05", today)).toBe("12 天");
    expect(ageText("2026-04-01", today)).toBe("5 個月");
    expect(ageText("2024-09-17", today)).toBe("2 歲");
    expect(ageText("2024-06-01", today)).toBe("2 歲 3 個月");
    expect(ageText("2027-01-01", today)).toBeNull();
  });

  it("daysSince counts calendar days", () => {
    expect(daysSince("2026-09-17", today)).toBe(0);
    expect(daysSince("2026-09-10", today)).toBe(7);
  });

  it("daysUntilAnniversary rolls to next year", () => {
    expect(daysUntilAnniversary("2020-09-17", today)).toBe(0);
    expect(daysUntilAnniversary("2020-09-20", today)).toBe(3);
    expect(daysUntilAnniversary("2020-09-16", today)).toBe(364);
  });

  it("resolveSelection falls back sensibly", () => {
    const pets = [pet("a"), pet("b")];
    expect(resolveSelection(pets, "b")).toBe("b");
    expect(resolveSelection(pets, ALL_PETS)).toBe(ALL_PETS);
    expect(resolveSelection([pet("a")], ALL_PETS)).toBe("a");
    expect(resolveSelection(pets, "gone")).toBe("a");
    expect(resolveSelection(pets, null)).toBe("a");
    expect(resolveSelection([], null)).toBe("");
  });

  it("defaultQuickTypes differ by species", () => {
    expect(defaultQuickTypes("dog")).toEqual(["feeding", "water", "poop", "pee", "outing"]);
    expect(defaultQuickTypes("cat")).toEqual(["feeding", "water", "litter_clean", "poop", "pee"]);
  });
});
