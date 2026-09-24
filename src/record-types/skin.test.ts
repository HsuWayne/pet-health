import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { skinType } from "@/record-types/skin";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "skin", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}

describe("skin type", () => {
  it("validates itch 1..10 and string arrays", () => {
    expect(skinType.payloadSchema.safeParse({ itchLevel: 5, bodyParts: ["ear_l"], symptoms: [] }).success).toBe(true);
    expect(skinType.payloadSchema.safeParse({ itchLevel: 0, bodyParts: [], symptoms: [] }).success).toBe(false);
    expect(skinType.payloadSchema.safeParse({ itchLevel: 11, bodyParts: [], symptoms: [] }).success).toBe(false);
    expect(skinType.payloadSchema.safeParse({ itchLevel: 5, bodyParts: "ear_l", symptoms: [] }).success).toBe(false);
  });

  it("summarises itch and part count", () => {
    expect(skinType.summary(rec({ itchLevel: 3, bodyParts: [], symptoms: [] }))).toBe("搔癢 3/10");
    expect(skinType.summary(rec({ itchLevel: 7, bodyParts: ["ear_l", "belly"], symptoms: ["redness"] }))).toBe("搔癢 7/10 · 2 個部位");
  });
});
