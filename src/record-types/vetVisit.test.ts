import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { vetVisitType } from "@/record-types/vetVisit";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "vet_visit", occurredAt: "2026-09-17T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}

describe("vet_visit type", () => {
  it("requires clinic and reason; cost is a non-negative integer", () => {
    expect(vetVisitType.payloadSchema.safeParse({ clinic: "康寧", reason: "皮膚紅腫" }).success).toBe(true);
    expect(vetVisitType.payloadSchema.safeParse({ clinic: "康寧", reason: "回診", diagnosis: "過敏", cost: 1200 }).success).toBe(true);
    expect(vetVisitType.payloadSchema.safeParse({ clinic: "", reason: "回診" }).success).toBe(false);
    expect(vetVisitType.payloadSchema.safeParse({ clinic: "康寧", reason: "回診", cost: 12.5 }).success).toBe(false);
  });

  it("summarises clinic and reason", () => {
    expect(vetVisitType.summary(rec({ clinic: "康寧", reason: "皮膚紅腫" }))).toBe("康寧:皮膚紅腫");
  });
});
