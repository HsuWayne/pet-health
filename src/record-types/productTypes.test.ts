import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { comboVaccineType, dewormingType, rabiesVaccineType } from "@/record-types/productTypes";

function rec(type: string, payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type, occurredAt: "2026-10-02T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}

describe("deworming and vaccine types", () => {
  it("have their codes, category, species and suggested repeat", () => {
    expect([dewormingType.code, rabiesVaccineType.code, comboVaccineType.code]).toEqual(["deworming", "rabies_vaccine", "combo_vaccine"]);
    for (const d of [dewormingType, rabiesVaccineType, comboVaccineType]) {
      expect(d.category).toBe("medical");
      expect(d.species).toEqual(["dog", "cat"]);
      expect(d.Form).not.toBeNull();
    }
    expect(dewormingType.suggestSchedule).toBe("monthly");
    expect(rabiesVaccineType.suggestSchedule).toBe("yearly");
    expect(comboVaccineType.suggestSchedule).toBe("yearly");
  });

  it("product is optional, trimmed and at most 40 characters", () => {
    expect(dewormingType.payloadSchema.safeParse({}).success).toBe(true);
    expect(dewormingType.payloadSchema.parse({ product: " 一錠除 " })).toEqual({ product: "一錠除" });
    expect(dewormingType.payloadSchema.safeParse({ product: "x".repeat(41) }).success).toBe(false);
  });

  it("summarises as the product, or as done without one", () => {
    expect(dewormingType.summary(rec("deworming", { product: "一錠除" }))).toBe("一錠除");
    expect(rabiesVaccineType.summary(rec("rabies_vaccine", {}))).toBe("已完成");
  });
});
