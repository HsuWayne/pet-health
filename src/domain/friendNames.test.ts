import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { friendNames } from "@/domain/friendNames";

function rec(payload: unknown): PetRecord {
  return { id: "r", petId: "p", type: "friend", occurredAt: "", photoIds: [], payload: payload as Record<string, unknown>, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}

describe("friendNames", () => {
  it("lists distinct trimmed names in the order first seen", () => {
    expect(friendNames([rec({ names: ["麻糬", "小黑炭"] }), rec({ names: [" 麻糬 ", "阿福"] })])).toEqual(["麻糬", "小黑炭", "阿福"]);
  });

  it("skips records whose payload is not a list of names", () => {
    expect(friendNames([rec({}), rec({ names: "麻糬" }), rec({ names: [1, "", "  ", "阿福"] })])).toEqual(["阿福"]);
    expect(friendNames([])).toEqual([]);
  });
});
