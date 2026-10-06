import { Wallet } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { emptyToUndefined, payloadError, toIntOrUndefined } from "@/components/form/formUtils";
import { RecentValues } from "@/components/form/RecentValues";
import { Input } from "@/components/ui/input";
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_CODES, type ExpenseCategory, expenseCategoryLabel } from "@/domain/expense/categories";
import { formatAmount } from "@/domain/expense/expense";
import type { RecordFormProps, RecordTypeDef } from "./types";

const schema = z.object({
  amount: z.int({ error: "請填整數金額" }).min(1, "金額要大於 0").max(9_999_999, "金額太大"),
  category: z.enum(EXPENSE_CATEGORY_CODES, { error: "請選分類" }),
  item: z.string().trim().max(40, "最多 40 字").optional(),
});
export type ExpensePayload = z.infer<typeof schema>;

function ExpenseForm({ form }: RecordFormProps) {
  return (
    <>
      <Field label="金額(元)" htmlFor="expense-amount" error={payloadError(form, "amount")}>
        <Input
          id="expense-amount"
          type="number"
          inputMode="numeric"
          min="1"
          step="1"
          className="h-12 text-base"
          {...form.register("payload.amount", { setValueAs: toIntOrUndefined })}
        />
      </Field>
      <Field label="分類" error={payloadError(form, "category")}>
        <Controller
          control={form.control}
          name="payload.category"
          render={({ field }) => (
            <ChoiceChips
              ariaLabel="分類"
              options={EXPENSE_CATEGORIES.map((c) => ({ value: c.code, label: c.label }))}
              value={field.value as ExpenseCategory | undefined}
              onChange={(v) => v && field.onChange(v)}
            />
          )}
        />
      </Field>
      <Field label="品項(可留空)" htmlFor="expense-item" error={payloadError(form, "item")}>
        <Input id="expense-item" className="h-12 text-base" placeholder="飼料、玩具、美容…" {...form.register("payload.item", { setValueAs: emptyToUndefined })} />
        <RecentValues form={form} name="payload.item" type="expense" field="item" label="以前記過的品項" />
      </Field>
    </>
  );
}

export const expenseType: RecordTypeDef<ExpensePayload> = {
  code: "expense",
  label: "支出",
  icon: Wallet,
  category: "activity",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { amount: 100, category: "other" },
  formDefaults: { amount: undefined, category: "food" },
  Form: ExpenseForm,
  summary: (r) => {
    const p = r.payload as ExpensePayload;
    const what = p.item ? `${expenseCategoryLabel(p.category)} · ${p.item}` : expenseCategoryLabel(p.category);
    return `${what} ${formatAmount(p.amount)}`;
  },
};
