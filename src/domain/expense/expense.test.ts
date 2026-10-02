import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { barPercent, formatAmount, monthSummary, toExpenseRows, yearSummary } from "@/domain/expense/expense";

/** Local wall-clock time as ISO, so the tests pass in any timezone. */
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).toISOString();

function rec(id: string, type: string, occurredAt: string, payload: unknown, extra: Partial<PetRecord> = {}): PetRecord {
  return { id, petId: "p1", type, occurredAt, photoIds: [], payload: payload as Record<string, unknown>, source: "manual", createdAt: "", updatedAt: "", dirty: 0, ...extra };
}

describe("toExpenseRows", () => {
  it("turns expense records and vet visits with a cost into rows, newest first", () => {
    const rows = toExpenseRows([
      rec("e1", "expense", at(2026, 10, 1), { amount: 1200, category: "food", item: "飼料" }),
      rec("v1", "vet_visit", at(2026, 10, 2), { clinic: "毛毛動物醫院", reason: "複診", cost: 1500 }),
      rec("e2", "expense", at(2026, 9, 30), { amount: 580, category: "supplies" }),
      rec("w1", "water", at(2026, 10, 2), { amountMl: 100 }),
    ]);
    expect(rows).toEqual([
      { recordId: "v1", petId: "p1", occurredAt: at(2026, 10, 2), amount: 1500, category: "medical", label: "毛毛動物醫院", source: "vet_visit" },
      { recordId: "e1", petId: "p1", occurredAt: at(2026, 10, 1), amount: 1200, category: "food", label: "飼料", source: "expense" },
      { recordId: "e2", petId: "p1", occurredAt: at(2026, 9, 30), amount: 580, category: "supplies", label: "", source: "expense" },
    ]);
  });

  it("skips vet visits without a positive cost", () => {
    expect(
      toExpenseRows([
        rec("v1", "vet_visit", at(2026, 10, 2), { clinic: "A", reason: "x" }),
        rec("v2", "vet_visit", at(2026, 10, 2), { clinic: "A", reason: "x", cost: 0 }),
      ]),
    ).toEqual([]);
  });

  it("skips broken or deleted rows instead of throwing", () => {
    expect(
      toExpenseRows([
        rec("b1", "expense", at(2026, 10, 1), { amount: "1200", category: "food" }),
        rec("b2", "expense", at(2026, 10, 1), { amount: 12.5, category: "food" }),
        rec("b3", "expense", at(2026, 10, 1), { amount: -5, category: "food" }),
        rec("b4", "expense", at(2026, 10, 1), { amount: 100, category: "toys" }),
        rec("b5", "expense", at(2026, 10, 1), null),
        rec("b6", "vet_visit", at(2026, 10, 1), { clinic: 5, reason: "x", cost: 300 }),
        rec("b7", "expense", at(2026, 10, 1), { amount: 100, category: "food" }, { deletedAt: at(2026, 10, 2) }),
      ]),
    ).toEqual([{ recordId: "b6", petId: "p1", occurredAt: at(2026, 10, 1), amount: 300, category: "medical", label: "", source: "vet_visit" }]);
  });
});

describe("monthSummary / yearSummary", () => {
  const rows = toExpenseRows([
    rec("e1", "expense", at(2026, 1, 1, 0), { amount: 100, category: "food" }),
    rec("e2", "expense", at(2026, 10, 1), { amount: 1200, category: "food" }),
    rec("v1", "vet_visit", at(2026, 10, 2), { clinic: "A", reason: "x", cost: 1500 }),
    rec("e3", "expense", at(2026, 12, 31, 23), { amount: 50, category: "other" }),
    rec("e4", "expense", at(2027, 1, 1, 0), { amount: 999, category: "other" }),
  ]);

  it("monthSummary totals the rows it is given, by category", () => {
    expect(monthSummary([])).toEqual({ total: 0, byCategory: { food: 0, medical: 0, grooming: 0, supplies: 0, other: 0 } });
    const october = rows.filter((r) => ["e2", "v1"].includes(r.recordId));
    expect(monthSummary(october)).toEqual({ total: 2700, byCategory: { food: 1200, medical: 1500, grooming: 0, supplies: 0, other: 0 } });
  });

  it("yearSummary buckets by local month and ignores other years", () => {
    const y = yearSummary(rows, 2026);
    expect(y.total).toBe(2850);
    expect(y.byCategory).toEqual({ food: 1300, medical: 1500, grooming: 0, supplies: 0, other: 50 });
    expect(y.byMonth).toEqual([100, 0, 0, 0, 0, 0, 0, 0, 0, 2700, 0, 50]);
    expect(yearSummary(rows, 2027).total).toBe(999);
    expect(yearSummary(rows, 2025).byMonth).toEqual(Array(12).fill(0));
  });
});

describe("formatAmount", () => {
  it("prefixes $ and groups thousands", () => {
    expect(formatAmount(0)).toBe("$0");
    expect(formatAmount(1200)).toBe("$1,200");
    expect(formatAmount(9999999)).toBe("$9,999,999");
  });
});

describe("barPercent", () => {
  it("scales to the tallest month and keeps a small month visible", () => {
    expect(barPercent(30000, 30000)).toBe(100);
    expect(barPercent(15000, 30000)).toBe(50);
    expect(barPercent(100, 30000)).toBe(4);
    expect(barPercent(0, 30000)).toBe(0);
    expect(barPercent(0, 0)).toBe(0);
  });
});
