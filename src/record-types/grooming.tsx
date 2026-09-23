import { Scissors } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { ToggleChips } from "@/components/form/ToggleChips";
import { emptyToUndefined, payloadError } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import type { RecordFormProps, RecordTypeDef } from "./types";

export const GROOMING_ITEMS = [
  { code: "bath", label: "洗澡" },
  { code: "haircut", label: "剪毛" },
  { code: "nails", label: "剪指甲" },
  { code: "ears", label: "清耳朵" },
  { code: "brush", label: "刷毛" },
  { code: "teeth", label: "刷牙" },
  { code: "anal_glands", label: "擠肛門腺" },
  { code: "other", label: "其他" },
];

const itemLabelByCode = new Map(GROOMING_ITEMS.map((i) => [i.code, i.label] as const));

export function groomingItemLabel(code: string): string {
  return itemLabelByCode.get(code) ?? code;
}

const schema = z.object({
  items: z.array(z.string()).min(1, "請至少選一個項目"),
  shop: z.string().trim().max(60, "最多 60 字").optional(),
});
export type GroomingPayload = z.infer<typeof schema>;

function GroomingForm({ form }: RecordFormProps) {
  return (
    <>
      <Field label="項目" error={payloadError(form, "items")}>
        <Controller
          control={form.control}
          name="payload.items"
          render={({ field }) => (
            <ToggleChips
              ariaLabel="美容項目"
              options={GROOMING_ITEMS.map((i) => ({ value: i.code, label: i.label }))}
              value={(field.value as string[] | undefined) ?? []}
              onChange={field.onChange}
            />
          )}
        />
      </Field>
      <Field label="店家(可留空)" htmlFor="grooming-shop" error={payloadError(form, "shop")}>
        <Input id="grooming-shop" className="h-12 text-base" placeholder="自己洗可留空" {...form.register("payload.shop", { setValueAs: emptyToUndefined })} />
      </Field>
    </>
  );
}

export const groomingType: RecordTypeDef<GroomingPayload> = {
  code: "grooming",
  label: "美容",
  icon: Scissors,
  category: "grooming",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { items: ["bath"] },
  formDefaults: { items: [] },
  Form: GroomingForm,
  summary: (r) => {
    const p = r.payload as GroomingPayload;
    const items = p.items.map(groomingItemLabel).join("、");
    return p.shop ? `${items} · ${p.shop}` : items;
  },
};
