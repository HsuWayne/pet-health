export interface ChartBox {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** viewBox of the report line charts; the margins hold the tick and date labels. */
export const CHART_BOX: ChartBox = { width: 320, height: 160, left: 32, right: 10, top: 14, bottom: 22 };

export function scaleX(t: number, tMin: number, tMax: number, box: ChartBox): number {
  const plot = box.width - box.left - box.right;
  if (tMax <= tMin) return box.left + plot / 2;
  return box.left + ((t - tMin) / (tMax - tMin)) * plot;
}

export function scaleY(v: number, vMin: number, vMax: number, box: ChartBox): number {
  const plot = box.height - box.top - box.bottom;
  if (vMax <= vMin) return box.top + plot / 2;
  return box.top + (1 - (v - vMin) / (vMax - vMin)) * plot;
}

const oneDecimal = (n: number): number => Math.round(n * 10) / 10;

/** The `points` attribute of an SVG polyline. */
export function polylinePoints(points: { x: number; y: number }[]): string {
  return points.map((p) => `${oneDecimal(p.x)},${oneDecimal(p.y)}`).join(" ");
}

/** A value axis fitted to the data with a little room above and below. */
export function valueBounds(values: number[]): { min: number; max: number } {
  if (values.length === 0) return { min: 0, max: 1 };
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = max === min ? 1 : (max - min) * 0.1;
  return { min: min - pad, max: max + pad };
}

export function valueTicks(min: number, max: number): number[] {
  return [min, (min + max) / 2, max];
}

export function formatTick(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

/** iOS Safari refuses a canvas above about 16.7 million pixels. */
export const MAX_EXPORT_PIXELS = 16_000_000;

/** Pixel ratio for the long image: 2, lowered for a long layout so the canvas stays under the limit, never below 1. */
export function exportScale(width: number, height: number): number {
  const area = width * height;
  if (area <= 0) return 1;
  if (area * 4 <= MAX_EXPORT_PIXELS) return 2;
  return Math.max(1, Math.floor(Math.sqrt(MAX_EXPORT_PIXELS / area) * 100) / 100);
}
