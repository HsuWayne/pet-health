import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { medicationType } from "@/record-types/medication";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "medication", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}

describe("medication type", () => {
  it("requires name; dose positive; route limited", () => {
    expect(medicationType.payloadSchema.safeParse({ name: "心絲蟲藥" }).success).toBe(true);
    expect(medicationType.payloadSchema.safeParse({ name: "抗生素", dose: 0.5, unit: "顆", route: "口服" }).success).toBe(true);
    expect(medicationType.payloadSchema.safeParse({ name: "" }).success).toBe(false);
    expect(medicationType.payloadSchema.safeParse({ name: "x", dose: -1 }).success).toBe(false);
    expect(medicationType.payloadSchema.safeParse({ name: "x", route: "吸入" }).success).toBe(false);
  });

  it("summarises name with optional dose", () => {
    expect(medicationType.summary(rec({ name: "心絲蟲藥" }))).toBe("心絲蟲藥");
    expect(medicationType.summary(rec({ name: "抗生素", dose: 0.5, unit: "顆" }))).toBe("抗生素 0.5顆");
  });
});
