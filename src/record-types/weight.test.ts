import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { weightType } from "@/record-types/weight";

function rec(payload: Record<string, unknown>): PetRecord {
  return {
    id: "r", petId: "p", type: "weight", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [], payload,
    source: "manual", createdAt: "", updatedAt: "",
    dirty: 0,
  };
}

describe("weight type", () => {
  it("accepts 0.1..120 kg", () => {
    expect(weightType.payloadSchema.safeParse({ kg: 4.3 }).success).toBe(true);
    expect(weightType.payloadSchema.safeParse({ kg: 0 }).success).toBe(false);
    expect(weightType.payloadSchema.safeParse({ kg: 121 }).success).toBe(false);
    expect(weightType.payloadSchema.safeParse({}).success).toBe(false);
  });

  it("summarises as kg", () => {
    expect(weightType.summary(rec({ kg: 4.3 }))).toBe("4.3 kg");
  });
});
