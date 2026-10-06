import { Pill } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { emptyToUndefined, payloadError, toNumberOrUndefined } from "@/components/form/formUtils";
import { RecentValues } from "@/components/form/RecentValues";
import { Input } from "@/components/ui/input";
import type { RecordFormProps, RecordTypeDef } from "./types";

const ROUTES = ["口服", "外用", "注射"] as const;

const schema = z.object({
  name: z.string().trim().min(1, "請填藥名").max(60, "最多 60 字"),
  dose: z.number({ error: "請填數字" }).positive("要大於 0").optional(),
  unit: z.string().trim().max(10, "最多 10 字").optional(),
  route: z.enum(ROUTES).optional(),
});
export type MedicationPayload = z.infer<typeof schema>;

function MedicationForm({ form, petId }: RecordFormProps) {
  return (
    <>
      <Field label="藥名" htmlFor="med-name" error={payloadError(form, "name")}>
        <Input id="med-name" className="h-12 text-base" {...form.register("payload.name")} />
        <RecentValues form={form} name="payload.name" type="medication" field="name" petId={petId} label="以前記過的藥" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="劑量(可留空)" htmlFor="med-dose" error={payloadError(form, "dose")}>
          <Input
            id="med-dose"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            className="h-12 text-base"
            {...form.register("payload.dose", { setValueAs: toNumberOrUndefined })}
          />
        </Field>
        <Field label="單位" htmlFor="med-unit" error={payloadError(form, "unit")}>
          <Input id="med-unit" className="h-12 text-base" placeholder="顆、ml、滴" {...form.register("payload.unit", { setValueAs: emptyToUndefined })} />
        </Field>
      </div>
      <Field label="途徑">
        <Controller
          control={form.control}
          name="payload.route"
          render={({ field }) => (
            <ChoiceChips
              ariaLabel="途徑"
              allowClear
              options={ROUTES.map((r) => ({ value: r, label: r }))}
              value={field.value as (typeof ROUTES)[number] | undefined}
              onChange={field.onChange}
            />
          )}
        />
      </Field>
    </>
  );
}

export const medicationType: RecordTypeDef<MedicationPayload> = {
  code: "medication",
  label: "用藥",
  icon: Pill,
  category: "medical",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { name: "藥物" },
  formDefaults: { name: "" },
  Form: MedicationForm,
  summary: (r) => {
    const p = r.payload as MedicationPayload;
    return p.dose ? `${p.name} ${p.dose}${p.unit ?? ""}` : p.name;
  },
};
