interface StatTileProps {
  value: string | number;
  unit?: string;
  label: string;
  sub?: string;
}

/** Number-first tile (Obe-style): big value, small unit, label under it. */
export function StatTile({ value, unit, label, sub }: StatTileProps) {
  return (
    <div role="group" aria-label={label} className="rounded-card bg-card p-3 shadow-card">
      <p className="font-heading text-2xl leading-none">
        {value}
        {unit && <span className="ml-1 text-sm text-muted-foreground">{unit}</span>}
      </p>
      <p className="mt-1 text-xs font-semibold text-muted-foreground">{label}</p>
      {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}
