import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { litterCleanType } from "@/record-types/litterClean";

describe("litter_clean type", () => {
  it("is cat only with an empty payload", () => {
    expect(litterCleanType.species).toEqual(["cat"]);
    expect(litterCleanType.payloadSchema.safeParse({}).success).toBe(true);
    expect(litterCleanType.Form).toBeNull();
  });

  it("summarises as done", () => {
    const r: PetRecord = { id: "r", petId: "p", type: "litter_clean", occurredAt: "", photoIds: [], payload: {}, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
    expect(litterCleanType.summary(r)).toBe("已清理");
  });
});
