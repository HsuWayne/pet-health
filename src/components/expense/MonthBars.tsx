import { formatAmount } from "@/domain/expense/expense";

interface MonthBarsProps {
  /** 12 totals, index 0 = January. */
  byMonth: number[];
  /** month is 1-12. */
  onPick: (month: number) => void;
}

/** Two rows of six months so every bar stays a 44px touch target at 375px. */
export function MonthBars({ byMonth, onPick }: MonthBarsProps) {
  const max = Math.max(...byMonth, 0);
  return (
    <div role="group" aria-label="各月支出" className="grid grid-cols-6 gap-x-1 gap-y-3 rounded-card bg-card p-4 shadow-card">
      {byMonth.map((amount, i) => (
        <button
          key={i}
          type="button"
          aria-label={`${i + 1} 月 ${formatAmount(amount)}`}
          onClick={() => onPick(i + 1)}
          className="flex min-h-11 min-w-11 cursor-pointer flex-col items-center gap-1 rounded-control transition-colors active:bg-muted"
        >
          <span className="flex h-20 w-full items-end justify-center">
            <span className="w-5 rounded-t-control bg-primary" style={{ height: `${max > 0 ? Math.round((amount / max) * 100) : 0}%` }} />
          </span>
          <span className="text-xs text-muted-foreground">{i + 1}月</span>
        </button>
      ))}
    </div>
  );
}
