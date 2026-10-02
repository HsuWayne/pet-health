import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { jointType } from "@/record-types/joint";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "joint", occurredAt: "2026-10-02T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}
const messages = (v: unknown) => {
  const r = jointType.payloadSchema.safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
};

describe("joint type", () => {
  it("is a dog health type", () => {
    expect(jointType.code).toBe("joint");
    expect(jointType.category).toBe("health");
    expect(jointType.species).toEqual(["dog"]);
  });

  it("limpScore is 0 to 3; a limp needs at least one limb", () => {
    expect(messages({ limpScore: 0, affectedLimbs: [] })).toEqual([]);
    expect(messages({ limpScore: 2, affectedLimbs: ["lh"] })).toEqual([]);
    expect(messages({ limpScore: 2, affectedLimbs: [] })).toEqual(["affectedLimbs: 請選受影響的腳"]);
    expect(messages({ limpScore: 4, affectedLimbs: ["lh"] })).not.toEqual([]);
    expect(messages({ affectedLimbs: [] })).toEqual(["limpScore: 請選跛行程度"]);
  });

  it("summarises the score and the limbs", () => {
    expect(jointType.summary(rec({ limpScore: 0, affectedLimbs: [] }))).toBe("正常");
    expect(jointType.summary(rec({ limpScore: 1, affectedLimbs: ["lh", "rh"] }))).toBe("跛行 輕微 · 左後、右後");
    expect(jointType.summary(rec({ limpScore: 3, affectedLimbs: ["zz"] }))).toBe("跛行 不敢著地 · zz");
  });
});
