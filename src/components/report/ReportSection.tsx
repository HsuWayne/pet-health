import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

interface ReportSectionProps {
  title: string;
  summary?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

export function ReportSection({ title, summary, open, onToggle, children }: ReportSectionProps) {
  return (
    <section aria-label={title} className="rounded-card bg-card shadow-card">
      <h2>
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-11 w-full cursor-pointer items-center gap-2 px-4 py-3 text-left">
          <span className="shrink-0 font-heading text-base">{title}</span>
          <span className="min-w-0 flex-1 truncate text-right text-sm text-muted-foreground">{summary}</span>
          <ChevronDown size={20} aria-hidden="true" className={`shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      </h2>
      {open && <div className="space-y-2 px-4 pb-4 text-sm">{children}</div>}
    </section>
  );
}
