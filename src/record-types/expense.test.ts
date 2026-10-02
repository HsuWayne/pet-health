import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { expenseType } from "@/record-types/expense";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "expense", occurredAt: "2026-10-02T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}
const ok = (v: unknown) => expenseType.payloadSchema.safeParse(v).success;

describe("expense type", () => {
  it("is an activity type for dogs and cats", () => {
    expect(expenseType.code).toBe("expense");
    expect(expenseType.category).toBe("activity");
    expect(expenseType.species).toEqual(["dog", "cat"]);
  });

  it("amount is a whole number from 1 to 9,999,999 in a known category", () => {
    expect(ok({ amount: 1, category: "food" })).toBe(true);
    expect(ok({ amount: 9_999_999, category: "other", item: "飼料" })).toBe(true);
    expect(ok({ amount: 0, category: "food" })).toBe(false);
    expect(ok({ amount: 10_000_000, category: "food" })).toBe(false);
    expect(ok({ amount: 12.5, category: "food" })).toBe(false);
    expect(ok({ category: "food" })).toBe(false);
    expect(ok({ amount: 100, category: "toys" })).toBe(false);
    expect(ok({ amount: 100, category: "food", item: "x".repeat(41) })).toBe(false);
  });

  it("summarises category, item and amount", () => {
    expect(expenseType.summary(rec({ amount: 1200, category: "food", item: "飼料" }))).toBe("食物 · 飼料 $1,200");
    expect(expenseType.summary(rec({ amount: 580, category: "supplies" }))).toBe("用品 $580");
  });
});
