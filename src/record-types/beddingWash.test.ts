import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { beddingWashType } from "@/record-types/beddingWash";

describe("bedding_wash type", () => {
  it("is for dogs and cats with an empty payload and no form", () => {
    expect(beddingWashType.code).toBe("bedding_wash");
    expect(beddingWashType.category).toBe("grooming");
    expect(beddingWashType.species).toEqual(["dog", "cat"]);
    expect(beddingWashType.payloadSchema.safeParse({}).success).toBe(true);
    expect(beddingWashType.Form).toBeNull();
  });

  it("summarises as washed", () => {
    const r: PetRecord = { id: "r", petId: "p", type: "bedding_wash", occurredAt: "", photoIds: [], payload: {}, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
    expect(beddingWashType.summary(r)).toBe("已清洗");
  });
});
