import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { buildReport, capList, type ReportInput } from "@/domain/report/report";

let seq = 0;
function rec(type: string, at: Date, payload: Record<string, unknown>, extra: Partial<PetRecord> = {}): PetRecord {
  seq += 1;
  const iso = at.toISOString();
  return { id: `r${seq}`, petId: "p1", type, occurredAt: iso, photoIds: [], payload, source: "manual", createdAt: iso, updatedAt: iso, dirty: 0, ...extra };
}
/** A local time in September 2026. */
const sep = (day: number, hour = 12) => new Date(2026, 8, day, hour);
const iso = (day: number, hour = 12) => sep(day, hour).toISOString();
const range = { from: new Date(2026, 8, 1).toISOString(), to: new Date(2026, 8, 30, 23, 59, 59, 999).toISOString() };
const build = (records: PetRecord[], extra: Partial<ReportInput> = {}) => buildReport({ records, feedingHistory: [], latestPreventive: {}, range, ...extra });

describe("buildReport", () => {
  it("reports no data for every section when there are no records", () => {
    const report = build([]);
    for (const section of Object.values(report)) expect(section.hasData).toBe(false);
  });

  it("skips deleted records, records outside the range, and payloads of the wrong shape", () => {
    const report = build([
      rec("weight", sep(2), { kg: 12 }, { deletedAt: iso(3) }),
      rec("weight", new Date(2026, 7, 31, 12), { kg: 12 }),
      rec("weight", sep(2), { kg: "heavy" }),
      rec("skin", sep(2), { itchLevel: "high", bodyParts: [], symptoms: [] }),
      rec("condition", sep(2), { appetite: 2 }),
      rec("poop", sep(2), { abnormal: true }),
      rec("pee", sep(2), { frequency: "often" }),
      rec("joint", sep(2), { limpScore: 9, affectedLimbs: [] }),
      rec("feeding", sep(2), { food: 42 }),
      rec("medication", sep(2), { name: " " }),
      rec("vet_visit", sep(2), { clinic: "A" }),
    ]);
    for (const section of Object.values(report)) expect(section.hasData).toBe(false);
  });

  it("weight: points oldest first with the change between the first and the last", () => {
    const { weight } = build([rec("weight", sep(20), { kg: 12.6 }), rec("weight", sep(2), { kg: 12.1 })]);
    expect(weight).toEqual({
      hasData: true,
      points: [
        { at: iso(2), value: 12.1 },
        { at: iso(20), value: 12.6 },
      ],
      deltaKg: 0.5,
      deltaPct: 4.1,
    });
  });

  it("weight: a single record has no change", () => {
    const { weight } = build([rec("weight", sep(2), { kg: 12.1 })]);
    expect(weight.points).toHaveLength(1);
    expect(weight.deltaKg).toBeUndefined();
    expect(weight.deltaPct).toBeUndefined();
  });

  it("skin: average, maximum, the highest level per day, and ranked parts and symptoms", () => {
    const { skin } = build([
      rec("skin", sep(3, 9), { itchLevel: 4, bodyParts: ["belly", "ear_l"], symptoms: ["redness"] }),
      rec("skin", sep(3, 20), { itchLevel: 6, bodyParts: ["belly"], symptoms: [] }),
      rec("skin", sep(10), { itchLevel: 8, bodyParts: ["belly", "groin"], symptoms: ["redness", "scab"] }),
    ]);
    expect(skin).toEqual({
      hasData: true,
      count: 3,
      avg: 6,
      max: 8,
      daily: [
        { at: iso(3), value: 6 },
        { at: iso(10), value: 8 },
      ],
      parts: [
        { key: "belly", count: 3 },
        { key: "ear_l", count: 1 },
        { key: "groin", count: 1 },
      ],
      symptoms: [
        { key: "redness", count: 2 },
        { key: "scab", count: 1 },
      ],
      newFoods: [],
    });
  });

  it("skin: keeps only the five most common parts", () => {
    const { skin } = build([rec("skin", sep(3), { itchLevel: 4, bodyParts: ["a", "b", "c", "d", "e", "f"], symptoms: [] })]);
    expect(skin.parts.map((p) => p.key)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("skin: carries the new foods of the range", () => {
    const history = [rec("feeding", new Date(2026, 7, 20, 8), { food: "雞肉飼料" }), rec("feeding", sep(14), { food: "鴨肉凍乾" })];
    const { skin } = build([], { feedingHistory: history });
    expect(skin.newFoods).toEqual([{ name: "鴨肉凍乾", date: iso(14) }]);
  });

  it("condition: counts poor days once per day, and totals vomiting", () => {
    const { condition } = build([
      rec("condition", sep(4, 9), { appetite: 1, energy: 2, vomitCount: 2, other: "咳嗽" }),
      rec("condition", sep(4, 20), { appetite: 1, energy: 1, vomitCount: 0 }),
      rec("condition", sep(9), { appetite: 3, energy: 3, vomitCount: 1 }),
    ]);
    expect(condition).toEqual({
      hasData: true,
      count: 3,
      poorAppetiteDays: 1,
      lowEnergyDays: 1,
      vomitTotal: 3,
      vomitDays: ["2026-09-04", "2026-09-09"],
      others: [{ at: iso(4, 9), text: "咳嗽" }],
    });
  });

  it("excretion: abnormal stools, the consistency spread, and pee frequency", () => {
    const { excretion } = build([
      rec("poop", sep(5), { consistency: 4, abnormal: false }),
      rec("poop", sep(6), { consistency: 6, abnormal: true }),
      rec("poop", sep(7), { consistency: 6, abnormal: false }),
      rec("pee", sep(5), { frequency: "more" }),
      rec("pee", sep(6), { frequency: "normal" }),
      rec("pee", sep(8), { frequency: "less" }),
    ]);
    expect(excretion).toEqual({
      hasData: true,
      poopCount: 3,
      abnormalCount: 1,
      abnormalDays: ["2026-09-06"],
      consistency: [
        { key: 4, count: 1 },
        { key: 6, count: 2 },
      ],
      peeCount: 3,
      peeMore: 1,
      peeLess: 1,
    });
  });

  it("joint: the highest score, each score, and each limb", () => {
    const { joint } = build([
      rec("joint", sep(5), { limpScore: 2, affectedLimbs: ["lh"] }),
      rec("joint", sep(8), { limpScore: 0, affectedLimbs: [] }),
      rec("joint", sep(9), { limpScore: 2, affectedLimbs: ["lh", "rh"] }),
    ]);
    expect(joint).toEqual({
      hasData: true,
      count: 3,
      maxScore: 2,
      scores: [
        { key: 0, count: 1 },
        { key: 2, count: 2 },
      ],
      limbs: [
        { key: "lh", count: 2 },
        { key: "rh", count: 1 },
      ],
    });
  });

  it("food: groups by name ignoring case and outer spaces, most frequent first, and flags new foods", () => {
    const inRange = [rec("feeding", sep(5), { food: "雞肉飼料" }), rec("feeding", sep(6), { food: " 雞肉飼料 " }), rec("feeding", sep(14), { food: "鴨肉凍乾" })];
    const history = [rec("feeding", new Date(2026, 7, 20, 8), { food: "雞肉飼料" }), ...inRange];
    const { food } = build(inRange, { feedingHistory: history });
    expect(food).toEqual({
      hasData: true,
      foods: [
        { name: "雞肉飼料", count: 2, firstAt: iso(5), lastAt: iso(6), isNew: false },
        { name: "鴨肉凍乾", count: 1, firstAt: iso(14), lastAt: iso(14), isNew: true },
      ],
    });
  });

  it("medication: groups by name and keeps the last dose, unit and route", () => {
    const { medication } = build([
      rec("medication", sep(3), { name: "Apoquel", dose: 1, unit: "顆", route: "口服" }),
      rec("medication", sep(10), { name: "apoquel", dose: 0.5, unit: "顆" }),
      rec("medication", sep(11), { name: "耳藥" }),
    ]);
    expect(medication).toEqual({
      hasData: true,
      meds: [
        { name: "apoquel", count: 2, firstAt: iso(3), lastAt: iso(10), lastDose: 0.5, lastUnit: "顆" },
        { name: "耳藥", count: 1, firstAt: iso(11), lastAt: iso(11) },
      ],
    });
  });

  it("preventive: the latest record of each type regardless of the range, and the count inside it", () => {
    const deworm = rec("deworming", new Date(2026, 7, 1, 12), { product: "全能狗 S" });
    const combo = rec("combo_vaccine", sep(12), {});
    const { preventive } = build([combo], { latestPreventive: { deworming: deworm, combo_vaccine: combo } });
    expect(preventive).toEqual({
      hasData: true,
      rows: [
        { type: "deworming", latestAt: deworm.occurredAt, latestProduct: "全能狗 S", countInRange: 0 },
        { type: "rabies_vaccine", countInRange: 0 },
        { type: "combo_vaccine", latestAt: iso(12), countInRange: 1 },
      ],
    });
  });

  it("vet: visits newest first without the cost", () => {
    const { vet } = build([rec("vet_visit", sep(7), { clinic: "A 動物醫院", reason: "皮膚", diagnosis: "過敏", cost: 800 }), rec("vet_visit", sep(15), { clinic: "B 動物醫院", reason: "回診" })]);
    expect(vet).toEqual({
      hasData: true,
      visits: [
        { at: iso(15), clinic: "B 動物醫院", reason: "回診" },
        { at: iso(7), clinic: "A 動物醫院", reason: "皮膚", diagnosis: "過敏" },
      ],
    });
  });
});

describe("capList", () => {
  it("keeps the first ten and counts the rest", () => {
    const items = Array.from({ length: 12 }, (_, i) => i);
    expect(capList(items)).toEqual({ items: items.slice(0, 10), more: 2 });
    expect(capList([1, 2])).toEqual({ items: [1, 2], more: 0 });
    expect(capList(items, 5).more).toBe(7);
  });
});
