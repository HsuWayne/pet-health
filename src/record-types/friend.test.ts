import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { friendType } from "@/record-types/friend";

const messages = (v: unknown) => {
  const r = friendType.payloadSchema.safeParse(v);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};

describe("friend type", () => {
  it("is a dog activity type", () => {
    expect(friendType.code).toBe("friend");
    expect(friendType.category).toBe("activity");
    expect(friendType.species).toEqual(["dog"]);
  });

  it("needs 1 to 10 names of at most 20 characters", () => {
    expect(messages({ names: ["麻糬"] })).toEqual([]);
    expect(messages({ names: [] })).toEqual(["請至少加一個朋友"]);
    expect(messages({ names: Array.from({ length: 11 }, (_, i) => `n${i}`) })).toEqual(["最多 10 個"]);
    expect(messages({ names: ["x".repeat(21)] })).toEqual(["名字最多 20 字"]);
    expect(messages({ names: ["  "] })).not.toEqual([]);
  });

  it("summarises who the pet played with", () => {
    const r: PetRecord = { id: "r", petId: "p", type: "friend", occurredAt: "", photoIds: [], payload: { names: ["麻糬", "小黑炭"] }, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
    expect(friendType.summary(r)).toBe("和 麻糬、小黑炭 玩");
  });
});
