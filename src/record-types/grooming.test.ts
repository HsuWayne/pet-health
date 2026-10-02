import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { GROOMING_ITEMS, groomingItemLabel, groomingType } from "@/record-types/grooming";

function rec(payload: Record<string, unknown>): PetRecord {
  return { id: "r", petId: "p", type: "grooming", occurredAt: "2026-09-23T00:00:00.000Z", photoIds: [], payload, source: "manual", createdAt: "", updatedAt: "", dirty: 0 };
}

describe("grooming type", () => {
  it("requires at least one item; shop is optional and trimmed", () => {
    expect(groomingType.payloadSchema.safeParse({ items: ["bath"] }).success).toBe(true);
    expect(groomingType.payloadSchema.safeParse({ items: ["bath", "nails"], shop: "毛孩美容" }).success).toBe(true);
    expect(groomingType.payloadSchema.safeParse({ items: [] }).success).toBe(false);
    expect(groomingType.payloadSchema.safeParse({ items: ["bath"], shop: "x".repeat(61) }).success).toBe(false);
  });

  it("labels items and falls back to the code", () => {
    expect(GROOMING_ITEMS).toHaveLength(8);
    expect(groomingItemLabel("bath")).toBe("洗澡");
    expect(groomingItemLabel("anal_glands")).toBe("擠肛門腺");
    expect(groomingItemLabel("zzz")).toBe("zzz");
  });

  it("summarises items and shop", () => {
    expect(groomingType.summary(rec({ items: ["bath", "nails"] }))).toBe("洗澡、剪指甲");
    expect(groomingType.summary(rec({ items: ["bath"], shop: "毛孩美容" }))).toBe("洗澡 · 毛孩美容");
  });

  it("shampoo is optional, at most 40 characters, and shown after 洗澡", () => {
    expect(groomingType.payloadSchema.safeParse({ items: ["bath"], shampoo: "低敏洗劑" }).success).toBe(true);
    expect(groomingType.payloadSchema.safeParse({ items: ["bath"], shampoo: "x".repeat(41) }).success).toBe(false);
    expect(groomingType.summary(rec({ items: ["bath", "nails"], shampoo: "低敏洗劑", shop: "毛孩美容" }))).toBe("洗澡(低敏洗劑)、剪指甲 · 毛孩美容");
    expect(groomingType.summary(rec({ items: ["nails"], shampoo: "低敏洗劑" }))).toBe("剪指甲");
  });
});
