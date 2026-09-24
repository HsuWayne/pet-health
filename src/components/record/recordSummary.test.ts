import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import type { RecordTypeDef } from "@/record-types";
import { summaryText } from "./recordSummary";

const record: PetRecord = { id: "r", petId: "p", type: "x", occurredAt: "2026-09-23T00:00:00.000Z", photoIds: [], payload: {}, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };

describe("summaryText", () => {
  it("returns the type code when the type is unknown", () => {
    expect(summaryText(undefined, record)).toBe("x");
  });
  it("shields the card from a summary that throws", () => {
    const def = { summary: () => { throw new Error("bad payload"); } } as unknown as RecordTypeDef;
    expect(summaryText(def, record)).toBe("無法顯示摘要");
  });
  it("passes a normal summary through", () => {
    const def = { summary: () => "ok" } as unknown as RecordTypeDef;
    expect(summaryText(def, record)).toBe("ok");
  });
});
