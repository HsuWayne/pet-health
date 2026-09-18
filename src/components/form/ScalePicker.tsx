interface ScalePickerProps {
  min: number;
  max: number;
  value: number | undefined;
  onChange: (value: number) => void;
  ariaLabel: string;
  /** Optional text under the grid, e.g. the 1–3 / 4–6 / 7–10 itch bands. */
  labels?: { from: number; to: number; text: string }[];
}

export function ScalePicker({ min, max, value, onChange, ariaLabel, labels }: ScalePickerProps) {
  const values = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  const band = value === undefined ? undefined : labels?.find((l) => value >= l.from && value <= l.to);
  return (
    <div>
      <div role="radiogroup" aria-label={ariaLabel} className="grid grid-cols-5 gap-2">
        {values.map((v) => {
          const selected = v === value;
          return (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={String(v)}
              onClick={() => onChange(v)}
              className={`h-11 cursor-pointer rounded-control border font-heading text-base transition-colors ${
                selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card active:bg-muted"
              }`}
            >
              {v}
            </button>
          );
        })}
      </div>
      {band && <p className="mt-2 text-sm text-muted-foreground">{band.text}</p>}
    </div>
  );
}
