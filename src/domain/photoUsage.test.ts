import { describe, expect, it } from "vitest";
import { formatMb, usageRatio } from "@/domain/photoUsage";

describe("photoUsage", () => {
  it("formats bytes as MB with one decimal, treating an absent value as zero", () => {
    expect(formatMb(12_897_485)).toBe("12.3 MB");
    expect(formatMb(300 * 1024 * 1024)).toBe("300.0 MB");
    expect(formatMb(0)).toBe("0.0 MB");
    expect(formatMb(undefined)).toBe("0.0 MB");
  });

  it("caps the ratio at 1 and answers 0 when the quota is unknown or zero", () => {
    expect(usageRatio(150, 300)).toBe(0.5);
    expect(usageRatio(400, 300)).toBe(1);
    expect(usageRatio(undefined, 300)).toBe(0);
    expect(usageRatio(5, undefined)).toBe(0);
    expect(usageRatio(5, 0)).toBe(0);
  });
});
