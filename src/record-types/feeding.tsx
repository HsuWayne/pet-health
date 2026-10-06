import { Utensils } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { payloadError, toNumberOrUndefined } from "@/components/form/formUtils";
import { RecentValues } from "@/components/form/RecentValues";
import { Input } from "@/components/ui/input";
import type { RecordFormProps, RecordTypeDef } from "./types";

const UNITS = ["g", "ml", "份"] as const;

const schema = z.object({
  food: z.string().trim().min(1, "請填食物").max(60, "最多 60 字"),
  amount: z.number({ error: "請填數字" }).positive("要大於 0").optional(),
  unit: z.enum(UNITS).optional(),
});
export type FeedingPayload = z.infer<typeof schema>;

function FeedingForm({ form, petId }: RecordFormProps) {
  return (
    <>
      <Field label="食物" htmlFor="feeding-food" error={payloadError(form, "food")}>
        <Input id="feeding-food" className="h-12 text-base" placeholder="飼料、罐頭、零食…" {...form.register("payload.food")} />
        <RecentValues form={form} name="payload.food" type="feeding" field="food" petId={petId} label="以前記過的食物" />
      </Field>
      <div className="grid grid-cols-[1fr_auto] items-end gap-3">
        <Field label="份量(可留空)" htmlFor="feeding-amount" error={payloadError(form, "amount")}>
          <Input
            id="feeding-amount"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            className="h-12 text-base"
            {...form.register("payload.amount", { setValueAs: toNumberOrUndefined })}
          />
        </Field>
        <Controller
          control={form.control}
          name="payload.unit"
          render={({ field }) => (
            <ChoiceChips
              ariaLabel="單位"
              options={UNITS.map((u) => ({ value: u, label: u }))}
              value={field.value as (typeof UNITS)[number] | undefined}
              onChange={field.onChange}
            />
          )}
        />
      </div>
    </>
  );
}

export const feedingType: RecordTypeDef<FeedingPayload> = {
  code: "feeding",
  label: "食物",
  icon: Utensils,
  category: "feeding",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { food: "飼料", unit: "g" },
  Form: FeedingForm,
  summary: (r) => {
    const p = r.payload as FeedingPayload;
    return p.amount ? `${p.food} ${p.amount}${p.unit ?? ""}` : p.food;
  },
};
