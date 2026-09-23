import type { CSSProperties } from "react";
import type { PhotoFocus } from "@/data/types";

export const DEFAULT_FOCUS: PhotoFocus = { x: 0.5, y: 0.5, scale: 1 };

const MIN_SCALE = 1;
const MAX_SCALE = 4;

const clamp = (v: number, min: number, max: number): number => (v < min ? min : v > max ? max : v);
const round3 = (v: number): number => Math.round(v * 1000) / 1000;

/** Keep x/y inside the photo and the zoom inside [1, 4], at 3 decimals. */
export function clampFocus(f: PhotoFocus): PhotoFocus {
  return {
    x: round3(clamp(f.x, 0, 1)),
    y: round3(clamp(f.y, 0, 1)),
    scale: round3(clamp(f.scale, MIN_SCALE, MAX_SCALE)),
  };
}

/**
 * Drag by (dxPx, dyPx) inside a viewport of viewportPx: the photo follows the finger,
 * so the focal point moves the other way, by a fraction shrinking with the zoom.
 */
export function panFocus(f: PhotoFocus, dxPx: number, dyPx: number, viewportPx: number): PhotoFocus {
  if (viewportPx <= 0) return clampFocus(f);
  const span = viewportPx * f.scale;
  return clampFocus({ x: f.x - dxPx / span, y: f.y - dyPx / span, scale: f.scale });
}

/** Multiply the zoom, keeping the same focal point. */
export function zoomFocus(f: PhotoFocus, factor: number): PhotoFocus {
  return clampFocus({ ...f, scale: f.scale * factor });
}

/** "25%" for 0.25, "33.3%" for 1/3 — one decimal, no trailing ".0". */
const pct = (v: number): string => `${Math.round(v * 1000) / 10}%`;

export function focusStyle(f: PhotoFocus): CSSProperties {
  const position = `${pct(f.x)} ${pct(f.y)}`;
  return { objectPosition: position, transform: `scale(${f.scale})`, transformOrigin: position };
}
