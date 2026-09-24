import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { poopType } from "@/record-types/poop";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "poop", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}

describe("poop type", () => {
  it("validates consistency 1..7 and abnormal flag", () => {
    expect(poopType.payloadSchema.safeParse({ consistency: 4, abnormal: false }).success).toBe(true);
    expect(poopType.payloadSchema.safeParse({ consistency: 7, abnormal: true, color: "黑" }).success).toBe(true);
    expect(poopType.payloadSchema.safeParse({ consistency: 0, abnormal: false }).success).toBe(false);
    expect(poopType.payloadSchema.safeParse({ consistency: 8, abnormal: false }).success).toBe(false);
    expect(poopType.payloadSchema.safeParse({ consistency: 4 }).success).toBe(false);
  });

  it("summarises consistency and abnormal marker", () => {
    expect(poopType.summary(rec({ consistency: 4, abnormal: false }))).toBe("硬度 4/7");
    expect(poopType.summary(rec({ consistency: 6, abnormal: true }))).toBe("硬度 6/7 · 異常");
  });
});
