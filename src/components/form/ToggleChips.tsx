interface ToggleChipsProps {
  options: { value: string; label: string }[];
  value: string[];
  onChange: (value: string[]) => void;
  ariaLabel: string;
}

export function ToggleChips({ options, value, onChange, ariaLabel }: ToggleChipsProps) {
  function toggle(v: string) {
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  }
  return (
    <div role="group" aria-label={ariaLabel} className="flex flex-wrap gap-2">
      {options.map((opt) => {
        const on = value.includes(opt.value);
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(opt.value)}
            className={`min-h-11 cursor-pointer rounded-pill border px-4 text-sm font-semibold transition-colors ${
              on ? "border-primary bg-primary-soft text-primary-foreground" : "border-border bg-card text-foreground active:bg-muted"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
