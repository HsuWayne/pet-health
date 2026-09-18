import { describe, expect, it } from "vitest";
import { emptyToUndefined, roundTo1, toIntOrUndefined, toNumberOrUndefined } from "@/components/form/formUtils";

describe("formUtils", () => {
  it("converts empty input to undefined and strings to numbers", () => {
    expect(toNumberOrUndefined("")).toBeUndefined();
    expect(toNumberOrUndefined(null)).toBeUndefined();
    expect(toNumberOrUndefined("12.5")).toBe(12.5);
    expect(toIntOrUndefined("12.7")).toBe(12);
    expect(toIntOrUndefined("")).toBeUndefined();
  });

  it("rounds to one decimal", () => {
    expect(roundTo1("4.36")).toBe(4.4);
    expect(roundTo1("")).toBeUndefined();
  });

  it("turns blank strings into undefined but keeps others", () => {
    expect(emptyToUndefined("  ")).toBeUndefined();
    expect(emptyToUndefined("柴犬")).toBe("柴犬");
    expect(emptyToUndefined(3)).toBe(3);
  });
});
