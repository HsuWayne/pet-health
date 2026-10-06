import type { DefaultValues } from "react-hook-form";
import { z } from "zod";
import { INVENTORY_UNITS, type InventoryItem, type NewInventoryItem, type Schedule } from "@/data/types";
import { EXPENSE_CATEGORY_CODES } from "@/domain/expense/categories";
import type { InventoryEstimate } from "@/domain/inventory/estimate";

const positive = (what: string) => z.number({ error: `請填${what}` }).positive("要大於 0");

export const inventoryFormSchema = z.object({
  name: z.string().trim().min(1, "請填名稱").max(60, "最多 60 字"),
  unit: z.enum(INVENTORY_UNITS),
  packageSize: positive("一包多少"),
  links: z
    .array(z.object({ scheduleId: z.string().min(1, "請選排程"), qtyPerEvent: positive("每次用量") }))
    .min(1, "至少連結一個排程")
    .superRefine((links, ctx) => {
      const seen = new Set<string>();
      links.forEach((l, i) => {
        if (seen.has(l.scheduleId)) ctx.addIssue({ code: "custom", path: [i, "scheduleId"], message: "這個排程已經連結了" });
        seen.add(l.scheduleId);
      });
    }),
  stockQty: z.number({ error: "請填剩餘量" }).min(0, "不可為負"),
  leadDays: z.int({ error: "請填 0 到 60" }).min(0, "請填 0 到 60").max(60, "請填 0 到 60"),
  expenseCategory: z.enum(EXPENSE_CATEGORY_CODES),
});
export type InventoryFormValues = z.infer<typeof inventoryFormSchema>;

/** Number fields start empty (undefined) so the user sees a blank, not a guess. */
export const EMPTY_INVENTORY_FORM: DefaultValues<InventoryFormValues> = {
  name: "",
  unit: "g",
  links: [{ scheduleId: "", qtyPerEvent: undefined }],
  leadDays: 3,
  expenseCategory: "food",
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Edit form: the stock shown is what is estimated to be left now (rounded), not the number typed last time. */
export function toFormValues(item: InventoryItem, estimate: InventoryEstimate | null): InventoryFormValues {
  return {
    name: item.name,
    unit: item.unit,
    packageSize: item.packageSize,
    links: item.links.map((l) => ({ scheduleId: l.scheduleId, qtyPerEvent: l.qtyPerEvent })),
    stockQty: round1(estimate ? estimate.remaining : item.stockQty),
    leadDays: item.leadDays,
    expenseCategory: item.expenseCategory,
  };
}

export function toNewItem(v: InventoryFormValues, today: string): NewInventoryItem {
  return {
    name: v.name.trim(),
    unit: v.unit,
    packageSize: v.packageSize,
    links: v.links.map((l) => ({ scheduleId: l.scheduleId, qtyPerEvent: l.qtyPerEvent })),
    stockQty: v.stockQty,
    stockAt: today,
    leadDays: v.leadDays,
    expenseCategory: v.expenseCategory,
  };
}

/** Edit patch: the countdown restarts from today only when the shown stock was changed. */
export function toPatch(v: InventoryFormValues, shownStock: number, today: string): Partial<NewInventoryItem> {
  const { stockQty, stockAt, ...rest } = toNewItem(v, today);
  return v.stockQty === shownStock ? rest : { ...rest, stockQty, stockAt };
}

/** A per-event quantity to prefill from the schedule's default content: feeding `amount` or medication `dose`. */
export function suggestedQty(schedule: Schedule): number | undefined {
  const t = schedule.payloadTemplate;
  const v = t?.amount ?? t?.dose;
  return typeof v === "number" && v > 0 ? v : undefined;
}
