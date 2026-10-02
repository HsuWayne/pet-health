import type { PetRecord } from "@/data/types";
import { EXPENSE_CATEGORIES, type ExpenseCategory, isExpenseCategory } from "./categories";

export interface ExpenseRow {
  recordId: string;
  petId: string;
  occurredAt: string;
  amount: number;
  category: ExpenseCategory;
  /** expense: the item ("" when not filled in); vet_visit: the clinic. */
  label: string;
  source: "expense" | "vet_visit";
}

export interface ExpenseSummary {
  total: number;
  byCategory: Record<ExpenseCategory, number>;
}

function isAmount(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v > 0;
}

function text(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/**
 * The one place that decides what counts as an expense: expense records, plus vet visits
 * with a cost (as medical). Rows that do not have a usable amount or category are skipped,
 * so synced or restored data that fails the form's validation cannot break the page.
 */
export function toExpenseRows(records: PetRecord[]): ExpenseRow[] {
  const rows: ExpenseRow[] = [];
  for (const r of records) {
    if (r.deletedAt) continue;
    const p = (r.payload ?? {}) as Record<string, unknown>;
    const base = { recordId: r.id, petId: r.petId, occurredAt: r.occurredAt };
    if (r.type === "expense") {
      if (isAmount(p.amount) && isExpenseCategory(p.category)) rows.push({ ...base, amount: p.amount, category: p.category, label: text(p.item), source: "expense" });
    } else if (r.type === "vet_visit") {
      if (isAmount(p.cost)) rows.push({ ...base, amount: p.cost, category: "medical", label: text(p.clinic), source: "vet_visit" });
    }
  }
  return rows.sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : a.occurredAt > b.occurredAt ? -1 : 0));
}

function emptyByCategory(): Record<ExpenseCategory, number> {
  return Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c.code, 0])) as Record<ExpenseCategory, number>;
}

/** Totals of the rows given; the caller passes one month's rows. */
export function monthSummary(rows: ExpenseRow[]): ExpenseSummary {
  const byCategory = emptyByCategory();
  let total = 0;
  for (const r of rows) {
    byCategory[r.category] += r.amount;
    total += r.amount;
  }
  return { total, byCategory };
}

/** Totals for one local calendar year, with a 12-slot month breakdown (index 0 = January). */
export function yearSummary(rows: ExpenseRow[], year: number): ExpenseSummary & { byMonth: number[] } {
  const byMonth: number[] = Array(12).fill(0);
  const inYear = rows.filter((r) => new Date(r.occurredAt).getFullYear() === year);
  for (const r of inYear) byMonth[new Date(r.occurredAt).getMonth()] += r.amount;
  return { ...monthSummary(inYear), byMonth };
}

/** Bar height in percent of the tallest month; a month with any spending stays visible. */
export function barPercent(amount: number, max: number): number {
  if (amount <= 0 || max <= 0) return 0;
  return Math.max(4, Math.round((amount / max) * 100));
}

export function formatAmount(amount: number): string {
  return `$${amount.toLocaleString("zh-TW")}`;
}
