import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { waterType } from "@/record-types/water";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "water", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}

describe("water type", () => {
  it("accepts integer ml in 1..5000", () => {
    expect(waterType.payloadSchema.safeParse({ amountMl: 150 }).success).toBe(true);
    expect(waterType.payloadSchema.safeParse({ amountMl: 0 }).success).toBe(false);
    expect(waterType.payloadSchema.safeParse({ amountMl: 12.5 }).success).toBe(false);
    expect(waterType.payloadSchema.safeParse({ amountMl: 5001 }).success).toBe(false);
  });

  it("summarises as ml", () => {
    expect(waterType.summary(rec({ amountMl: 150 }))).toBe("150 ml");
  });
});
