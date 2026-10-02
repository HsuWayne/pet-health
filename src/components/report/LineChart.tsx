import { CHART_BOX, formatTick, polylinePoints, scaleX, scaleY, valueBounds, valueTicks } from "@/domain/report/chart";
import { dateLabel, type IsoRange } from "@/domain/report/range";
import type { DatedValue } from "@/domain/report/report";

interface LineChartProps {
  /** Oldest first. */
  points: DatedValue[];
  range: IsoRange;
  /** A fixed value axis; fitted to the data when omitted. */
  bounds?: { min: number; max: number };
  /** Vertical lines with a label on top. */
  markers?: { at: string; label: string }[];
  ariaLabel: string;
  /** Text color class of the line, e.g. "text-cat-health". */
  className: string;
}

const ANCHORS = ["start", "middle", "end"] as const;

export function LineChart({ points, range, bounds, markers = [], ariaLabel, className }: LineChartProps) {
  const box = CHART_BOX;
  const tMin = Date.parse(range.from);
  const tMax = Date.parse(range.to);
  const { min, max } = bounds ?? valueBounds(points.map((p) => p.value));
  const xy = points.map((p) => ({ x: scaleX(Date.parse(p.at), tMin, tMax, box), y: scaleY(p.value, min, max, box) }));
  const right = box.width - box.right;
  const bottom = box.height - box.bottom;
  const dates = [
    { x: box.left, at: range.from },
    { x: (box.left + right) / 2, at: new Date((tMin + tMax) / 2).toISOString() },
    { x: right, at: range.to },
  ];
  return (
    <svg viewBox={`0 0 ${box.width} ${box.height}`} role="img" aria-label={ariaLabel} className="w-full">
      {valueTicks(min, max).map((v) => {
        const y = scaleY(v, min, max, box);
        return (
          <g key={v}>
            <line x1={box.left} x2={right} y1={y} y2={y} stroke="currentColor" strokeWidth="1" className="text-border" />
            <text x={box.left - 4} y={y + 3} textAnchor="end" fill="currentColor" className="text-[10px] text-muted-foreground">
              {formatTick(v)}
            </text>
          </g>
        );
      })}
      {dates.map((d, i) => (
        <text key={i} x={d.x} y={box.height - 6} textAnchor={ANCHORS[i]} fill="currentColor" className="text-[10px] text-muted-foreground">
          {dateLabel(d.at, range)}
        </text>
      ))}
      {markers.map((m) => {
        const x = scaleX(Date.parse(m.at), tMin, tMax, box);
        return (
          <g key={m.label} className="text-muted-foreground">
            <line x1={x} x2={x} y1={box.top} y2={bottom} stroke="currentColor" strokeWidth="1" strokeDasharray="3 3" />
            <text x={x} y={box.top - 3} textAnchor="middle" fill="currentColor" className="text-[10px] font-semibold">
              {m.label}
            </text>
          </g>
        );
      })}
      <g className={className}>
        <polyline points={polylinePoints(xy)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {xy.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r="3" fill="currentColor" />
        ))}
      </g>
    </svg>
  );
}
