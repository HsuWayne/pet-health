import { useRef, useState } from "react";
import { Input } from "@/components/ui/input";

interface SearchSelectOption {
  value: string;
  label: string;
  hint?: string;
}

interface SearchSelectProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: SearchSelectOption[];
  placeholder?: string;
  ariaLabel: string;
}

/** Combobox: free text plus a suggestion list, filtered by the caller and passed in as `options`. */
export function SearchSelect({ id, value, onChange, options, placeholder, ariaLabel }: SearchSelectProps) {
  const [open, setOpen] = useState(false);
  // Touch-scrolling the list blurs the input on iOS; keep the list open until the touch ends.
  const touchingList = useRef(false);
  const listboxId = `${id}-listbox`;
  const showList = open && options.length > 0;

  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={showList}
        aria-controls={listboxId}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder={placeholder}
        className="h-12 text-base"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => { if (!touchingList.current) setOpen(false); }, 150)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
      />
      {showList && (
        <ul
          id={listboxId}
          role="listbox"
          className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto overscroll-contain rounded-control border border-border bg-card shadow-card"
          onTouchStart={() => {
            touchingList.current = true;
          }}
          onTouchEnd={() => {
            touchingList.current = false;
          }}
          onTouchCancel={() => {
            touchingList.current = false;
          }}
        >
          {options.map((opt) => (
            <li key={opt.value} role="option" aria-selected={opt.value === value}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span className="text-foreground">{opt.label}</span>
                {opt.hint && <span className="text-xs text-muted-foreground">{opt.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
