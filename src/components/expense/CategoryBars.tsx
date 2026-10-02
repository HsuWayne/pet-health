import { EXPENSE_CATEGORIES } from "@/domain/expense/categories";
import { type ExpenseSummary, formatAmount } from "@/domain/expense/expense";

/** One row per category that has spending: label, amount and its share of the total. */
export function CategoryBars({ summary }: { summary: ExpenseSummary }) {
  const shown = EXPENSE_CATEGORIES.filter((c) => summary.byCategory[c.code] > 0);
  if (shown.length === 0) return null;
  return (
    <ul aria-label="分類小計" className="space-y-3 rounded-card bg-card p-4 shadow-card">
      {shown.map((c) => {
        const amount = summary.byCategory[c.code];
        return (
          <li key={c.code}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-semibold">{c.label}</span>
              <span>{formatAmount(amount)}</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-pill bg-muted">
              <div className="h-full rounded-pill bg-primary" style={{ width: `${Math.round((amount / summary.total) * 100)}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
