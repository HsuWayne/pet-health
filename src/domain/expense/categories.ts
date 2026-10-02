export const EXPENSE_CATEGORIES = [
  { code: "food", label: "食物" },
  { code: "medical", label: "醫療" },
  { code: "grooming", label: "美容" },
  { code: "supplies", label: "用品" },
  { code: "other", label: "其他" },
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]["code"];

export const EXPENSE_CATEGORY_CODES = EXPENSE_CATEGORIES.map((c) => c.code) as [ExpenseCategory, ...ExpenseCategory[]];

const labelByCode = new Map<string, string>(EXPENSE_CATEGORIES.map((c) => [c.code, c.label]));

export function expenseCategoryLabel(code: string): string {
  return labelByCode.get(code) ?? code;
}

export function isExpenseCategory(v: unknown): v is ExpenseCategory {
  return typeof v === "string" && labelByCode.has(v);
}
