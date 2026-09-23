import { describe, expect, it } from "vitest";
import { DEFAULT_FOCUS, clampFocus, focusStyle, panFocus, zoomFocus } from "@/domain/photoFocus";

describe("photoFocus", () => {
  it("clamps into range and rounds", () => {
    expect(clampFocus({ x: -1, y: 2, scale: 9 })).toEqual({ x: 0, y: 1, scale: 4 });
    expect(clampFocus({ x: 0.33333, y: 0.5, scale: 0.5 })).toEqual({ x: 0.333, y: 0.5, scale: 1 });
  });

  it("pans against the drag direction, scaled by zoom", () => {
    expect(panFocus(DEFAULT_FOCUS, 64, 0, 256)).toEqual({ x: 0.25, y: 0.5, scale: 1 });
    expect(panFocus({ x: 0.5, y: 0.5, scale: 2 }, 64, -64, 256)).toEqual({ x: 0.375, y: 0.625, scale: 2 });
    expect(panFocus(DEFAULT_FOCUS, 10_000, 0, 256).x).toBe(0);
  });

  it("zooms around the same focal point", () => {
    expect(zoomFocus({ x: 0.2, y: 0.8, scale: 1 }, 1.5)).toEqual({ x: 0.2, y: 0.8, scale: 1.5 });
    expect(zoomFocus({ x: 0.2, y: 0.8, scale: 3 }, 2).scale).toBe(4);
  });

  it("produces the css for object-position and scale", () => {
    expect(focusStyle({ x: 0.25, y: 0.5, scale: 1.5 })).toEqual({ objectPosition: "25% 50%", transform: "scale(1.5)", transformOrigin: "25% 50%" });
  });
});
