import { describe, expect, it } from "vitest";
import { ALL_BODY_PART_CODES, BODY_PART_GROUPS, ITCH_BANDS, MEDICAL_DISCLAIMER, SKIN_SYMPTOMS, bodyPartLabel, symptomLabel } from "@/record-types/skinCodes";

describe("skin codes", () => {
  it("has 26 unique body part codes in four groups", () => {
    expect(BODY_PART_GROUPS).toHaveLength(4);
    expect(ALL_BODY_PART_CODES).toHaveLength(26);
    expect(new Set(ALL_BODY_PART_CODES).size).toBe(26);
    expect(ALL_BODY_PART_CODES.filter((c) => c.startsWith("paw_"))).toHaveLength(12);
    expect(ALL_BODY_PART_CODES).toContain("paw_rh_web_outer");
  });

  it("labels known codes and falls back to the code", () => {
    expect(bodyPartLabel("ear_l")).toBe("左耳");
    expect(bodyPartLabel("paw_lf_web_inner")).toBe("左前腳趾縫(內)");
    expect(bodyPartLabel("tail")).toBe("tail");
    expect(symptomLabel("hair_loss")).toBe("掉毛");
    expect(SKIN_SYMPTOMS).toHaveLength(7);
  });

  it("itch bands cover 1..10 and are marked as non-medical", () => {
    for (let v = 1; v <= 10; v++) expect(ITCH_BANDS.some((b) => v >= b.from && v <= b.to)).toBe(true);
    for (const b of ITCH_BANDS) expect(b.text).toContain("非醫療建議");
    expect(MEDICAL_DISCLAIMER).toBe("本 App 的量表與紀錄僅供飼主觀察與與獸醫溝通,不構成醫療建議。");
  });
});
