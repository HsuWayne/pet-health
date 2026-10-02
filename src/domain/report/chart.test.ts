import { describe, expect, it } from "vitest";
import { CHART_BOX, exportScale, formatTick, polylinePoints, scaleX, scaleY, valueBounds, valueTicks } from "@/domain/report/chart";

describe("scaleX / scaleY", () => {
  it("maps the range onto the plot area", () => {
    expect(scaleX(0, 0, 100, CHART_BOX)).toBe(32);
    expect(scaleX(100, 0, 100, CHART_BOX)).toBe(310);
    expect(scaleX(50, 0, 100, CHART_BOX)).toBe(171);
    expect(scaleY(0, 0, 10, CHART_BOX)).toBe(138);
    expect(scaleY(10, 0, 10, CHART_BOX)).toBe(14);
  });
  it("centres everything when the range is empty instead of dividing by zero", () => {
    expect(scaleX(5, 5, 5, CHART_BOX)).toBe(171);
    expect(scaleY(5, 5, 5, CHART_BOX)).toBe(76);
  });
});

describe("polylinePoints", () => {
  it("joins the points, rounded to one decimal", () => {
    expect(
      polylinePoints([
        { x: 32, y: 138 },
        { x: 171.04, y: 76.26 },
      ]),
    ).toBe("32,138 171,76.3");
    expect(polylinePoints([])).toBe("");
  });
});

describe("valueBounds", () => {
  it("pads the data by a tenth of its span", () => {
    const b = valueBounds([12.1, 12.6]);
    expect(b.min).toBeCloseTo(12.05);
    expect(b.max).toBeCloseTo(12.65);
  });
  it("opens a span of two when every value is the same", () => {
    expect(valueBounds([5, 5])).toEqual({ min: 4, max: 6 });
  });
  it("has a usable range with no values", () => {
    expect(valueBounds([])).toEqual({ min: 0, max: 1 });
  });
});

describe("valueTicks / formatTick", () => {
  it("gives the bottom, the middle and the top", () => {
    expect(valueTicks(0, 10)).toEqual([0, 5, 10]);
  });
  it("prints whole numbers bare and the rest with one decimal", () => {
    expect(formatTick(5)).toBe("5");
    expect(formatTick(12.5)).toBe("12.5");
    expect(formatTick(12.44)).toBe("12.4");
  });
});

describe("exportScale", () => {
  it("is 2 while the image stays under the canvas area limit", () => {
    expect(exportScale(390, 5000)).toBe(2);
  });
  it("drops below 2 for a long image, rounded down", () => {
    expect(exportScale(390, 12000)).toBe(1.84);
  });
  it("never goes below 1", () => {
    expect(exportScale(390, 50000)).toBe(1);
    expect(exportScale(0, 0)).toBe(1);
  });
});
