import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { recentValues } from "@/domain/recentValues";

function rec(payload: unknown): PetRecord {
  return { id: "r", petId: "p", type: "vet_visit", occurredAt: "", photoIds: [], payload: payload as Record<string, unknown>, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}

describe("recentValues", () => {
  it("lists distinct trimmed values of the field in the order first seen", () => {
    const records = [rec({ clinic: "幸福動物醫院" }), rec({ clinic: " 幸福動物醫院 " }), rec({ clinic: "大安動物醫院" })];
    expect(recentValues(records, "clinic")).toEqual(["幸福動物醫院", "大安動物醫院"]);
  });

  it("skips records whose field is missing, not a string or blank", () => {
    expect(recentValues([rec({}), rec({ clinic: 3 }), rec({ clinic: "  " }), rec(undefined), rec({ clinic: "大安動物醫院" })], "clinic")).toEqual(["大安動物醫院"]);
    expect(recentValues([], "clinic")).toEqual([]);
  });

  it("stops at the limit", () => {
    const records = ["a", "b", "c", "d", "e", "f", "g", "h", "i"].map((v) => rec({ clinic: v }));
    expect(recentValues(records, "clinic")).toHaveLength(8);
    expect(recentValues(records, "clinic", 2)).toEqual(["a", "b"]);
  });
});
