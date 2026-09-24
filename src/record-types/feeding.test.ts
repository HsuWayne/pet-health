import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { feedingType } from "@/record-types/feeding";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "feeding", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}

describe("feeding type", () => {
  it("requires food, amount optional and positive", () => {
    expect(feedingType.payloadSchema.safeParse({ food: "飼料" }).success).toBe(true);
    expect(feedingType.payloadSchema.safeParse({ food: "飼料", amount: 80, unit: "g" }).success).toBe(true);
    expect(feedingType.payloadSchema.safeParse({ food: "" }).success).toBe(false);
    expect(feedingType.payloadSchema.safeParse({ food: "飼料", amount: 0 }).success).toBe(false);
    expect(feedingType.payloadSchema.safeParse({ food: "飼料", unit: "kg" }).success).toBe(false);
  });

  it("summarises food with optional amount", () => {
    expect(feedingType.summary(rec({ food: "飼料" }))).toBe("飼料");
    expect(feedingType.summary(rec({ food: "飼料", amount: 80, unit: "g" }))).toBe("飼料 80g");
    expect(feedingType.summary(rec({ food: "罐頭", amount: 1, unit: "份" }))).toBe("罐頭 1份");
  });
});
