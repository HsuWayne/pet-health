import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { findNewFoods, foodMarkers } from "@/domain/report/newFoods";

let seq = 0;
function feeding(at: Date, food: unknown, extra: Partial<PetRecord> = {}): PetRecord {
  seq += 1;
  const iso = at.toISOString();
  return { id: `f${seq}`, petId: "p1", type: "feeding", occurredAt: iso, photoIds: [], payload: { food }, source: "manual", createdAt: iso, updatedAt: iso, dirty: 0, ...extra };
}
const range = { from: new Date(2026, 8, 1).toISOString(), to: new Date(2026, 8, 30, 23, 59, 59, 999).toISOString() };

describe("findNewFoods", () => {
  it("returns foods whose first record ever falls inside the range, oldest first", () => {
    const history = [
      feeding(new Date(2026, 7, 20, 8), "雞肉飼料"),
      feeding(new Date(2026, 8, 5, 8), "雞肉飼料"),
      feeding(new Date(2026, 8, 20, 8), "牛肉罐頭"),
      feeding(new Date(2026, 8, 14, 8), "鴨肉凍乾"),
      feeding(new Date(2026, 8, 16, 8), "鴨肉凍乾"),
    ];
    expect(findNewFoods(history, range)).toEqual([
      { name: "鴨肉凍乾", date: new Date(2026, 8, 14, 8).toISOString() },
      { name: "牛肉罐頭", date: new Date(2026, 8, 20, 8).toISOString() },
    ]);
  });
  it("marks nothing when there is no feeding record before the range (no baseline)", () => {
    expect(findNewFoods([feeding(new Date(2026, 8, 5, 8), "雞肉飼料"), feeding(new Date(2026, 8, 6, 8), "鴨肉凍乾")], range)).toEqual([]);
  });
  it("treats names that differ only by case or outer spaces as one food", () => {
    const history = [feeding(new Date(2026, 7, 20, 8), "Royal Canin"), feeding(new Date(2026, 8, 5, 8), " royal canin ")];
    expect(findNewFoods(history, range)).toEqual([]);
  });
  it("ignores deleted records, records without a food name, and first records after the range", () => {
    const history = [
      feeding(new Date(2026, 7, 20, 8), "雞肉飼料"),
      feeding(new Date(2026, 8, 5, 8), "鴨肉凍乾", { deletedAt: new Date(2026, 8, 6).toISOString() }),
      feeding(new Date(2026, 8, 7, 8), 42),
      feeding(new Date(2026, 9, 1, 8), "鹿肉"),
    ];
    expect(findNewFoods(history, range)).toEqual([]);
  });
});

describe("foodMarkers", () => {
  it("numbers the days; foods first eaten on the same day share a number and one marker", () => {
    const foods = [
      { name: "鴨肉凍乾", date: new Date(2026, 8, 14, 8).toISOString() },
      { name: "羊奶", date: new Date(2026, 8, 14, 19).toISOString() },
      { name: "牛肉罐頭", date: new Date(2026, 8, 20, 8).toISOString() },
    ];
    expect(foodMarkers(foods)).toEqual({
      markers: [
        { at: foods[0].date, label: "1" },
        { at: foods[2].date, label: "2" },
      ],
      numbered: [
        { ...foods[0], no: 1 },
        { ...foods[1], no: 1 },
        { ...foods[2], no: 2 },
      ],
    });
  });
});
