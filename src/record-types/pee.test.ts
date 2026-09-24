import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { peeType } from "@/record-types/pee";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "pee", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}

describe("pee type", () => {
  it("validates frequency enum", () => {
    expect(peeType.payloadSchema.safeParse({ frequency: "normal" }).success).toBe(true);
    expect(peeType.payloadSchema.safeParse({ frequency: "more", color: "深黃" }).success).toBe(true);
    expect(peeType.payloadSchema.safeParse({ frequency: "lots" }).success).toBe(false);
  });

  it("summarises in Chinese", () => {
    expect(peeType.summary(rec({ frequency: "normal" }))).toBe("頻率正常");
    expect(peeType.summary(rec({ frequency: "less", color: "深黃" }))).toBe("頻率偏少 · 深黃");
  });
});
