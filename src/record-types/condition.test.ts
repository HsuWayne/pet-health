import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { conditionType } from "@/record-types/condition";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "condition", occurredAt: "2026-10-02T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}
const ok = (v: unknown) => conditionType.payloadSchema.safeParse(v).success;

describe("condition type", () => {
  it("is a health type for dogs and cats", () => {
    expect(conditionType.code).toBe("condition");
    expect(conditionType.category).toBe("health");
    expect(conditionType.species).toEqual(["dog", "cat"]);
  });

  it("bounds appetite, energy and vomit count", () => {
    expect(ok({ appetite: 3, energy: 3, vomitCount: 0 })).toBe(true);
    expect(ok({ appetite: 1, energy: 2, vomitCount: 20, other: "拉肚子" })).toBe(true);
    expect(ok({ appetite: 0, energy: 3, vomitCount: 0 })).toBe(false);
    expect(ok({ appetite: 3, energy: 4, vomitCount: 0 })).toBe(false);
    expect(ok({ appetite: 3, energy: 3, vomitCount: 21 })).toBe(false);
    expect(ok({ appetite: 3, energy: 3, vomitCount: -1 })).toBe(false);
    expect(ok({ appetite: 3, energy: 3 })).toBe(false);
    expect(ok({ appetite: 3, energy: 3, vomitCount: 0, other: "x".repeat(101) })).toBe(false);
  });

  it("summarises appetite and energy; vomiting and other only when present", () => {
    expect(conditionType.summary(rec({ appetite: 3, energy: 3, vomitCount: 0 }))).toBe("食慾 正常 · 精神 正常");
    expect(conditionType.summary(rec({ appetite: 3, energy: 1, vomitCount: 2 }))).toBe("食慾 正常 · 精神 差 · 嘔吐 2 次");
    expect(conditionType.summary(rec({ appetite: 2, energy: 2, vomitCount: 0, other: "拉肚子" }))).toBe("食慾 普通 · 精神 普通 · 拉肚子");
  });
});
