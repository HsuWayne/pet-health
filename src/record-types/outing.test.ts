import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { activityLabel, outingType } from "@/record-types/outing";

function rec(payload: Record<string, unknown>, endedAt?: string): PetRecord {
  return { id: "r", petId: "p", type: "outing", occurredAt: "2026-09-17T01:00:00.000Z", endedAt, photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}

describe("outing type", () => {
  it("accepts presets and custom activity, optional non-negative distance", () => {
    expect(outingType.payloadSchema.safeParse({ activity: "walk" }).success).toBe(true);
    expect(outingType.payloadSchema.safeParse({ activity: "看海", distanceM: 1200 }).success).toBe(true);
    expect(outingType.payloadSchema.safeParse({ activity: "" }).success).toBe(false);
    expect(outingType.payloadSchema.safeParse({ activity: "walk", distanceM: -1 }).success).toBe(false);
  });

  it("is dog by default and has duration", () => {
    expect(outingType.species).toEqual(["dog"]);
    expect(outingType.hasDuration).toBe(true);
  });

  it("summarises label, duration and distance", () => {
    expect(activityLabel("walk")).toBe("散步");
    expect(activityLabel("看海")).toBe("看海");
    expect(outingType.summary(rec({ activity: "walk" }))).toBe("散步");
    expect(outingType.summary(rec({ activity: "walk" }, "2026-09-17T01:45:00.000Z"))).toBe("散步 · 45 分鐘");
    expect(outingType.summary(rec({ activity: "hike", distanceM: 3500 }, "2026-09-17T03:00:00.000Z"))).toBe("爬山 · 2 小時 · 3.5 km");
  });
});
