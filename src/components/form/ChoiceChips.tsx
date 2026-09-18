interface ChoiceChipsProps<T extends string> {
  options: { value: T; label: string }[];
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  ariaLabel: string;
  /** Tapping the selected chip again clears the value. */
  allowClear?: boolean;
}

export function ChoiceChips<T extends string>({ options, value, onChange, ariaLabel, allowClear = false }: ChoiceChipsProps<T>) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="flex flex-wrap gap-2">
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(selected && allowClear ? undefined : opt.value)}
            className={`min-h-11 cursor-pointer rounded-pill border px-4 text-sm font-semibold transition-colors ${
              selected
                ? "border-primary bg-primary-soft text-primary-foreground"
                : "border-border bg-card text-foreground active:bg-muted"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
