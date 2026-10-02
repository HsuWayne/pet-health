import { expenseCategoryLabel } from "@/domain/expense/categories";
import { type ExpenseRow, formatAmount } from "@/domain/expense/expense";

interface ExpenseListProps {
  rows: ExpenseRow[];
  /** Given in all-pets mode: each row is tagged with its pet's name. */
  petNameById?: Map<string, string>;
  onOpen: (row: ExpenseRow) => void;
}

export function ExpenseList({ rows, petNameById, onOpen }: ExpenseListProps) {
  return (
    <ul aria-label="支出明細" className="overflow-hidden rounded-card bg-card shadow-card">
      {rows.map((row) => {
        const d = new Date(row.occurredAt);
        const category = expenseCategoryLabel(row.category);
        const detail = [category, row.source === "vet_visit" ? "就醫" : undefined, petNameById?.get(row.petId)].filter(Boolean).join(" · ");
        return (
          <li key={row.recordId} className="border-b border-border last:border-b-0">
            <button type="button" onClick={() => onOpen(row)} className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-2 text-left transition-colors active:bg-muted">
              <span className="w-11 shrink-0 text-sm text-muted-foreground">
                {d.getMonth() + 1}/{d.getDate()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{row.label || category}</span>
                <span className="block truncate text-sm text-muted-foreground">{detail}</span>
              </span>
              <span className="shrink-0 font-heading">{formatAmount(row.amount)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
