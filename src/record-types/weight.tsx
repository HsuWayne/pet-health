import { Scale } from "lucide-react";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { payloadError, roundTo1 } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import type { RecordFormProps, RecordTypeDef } from "./types";

const schema = z.object({
  kg: z.number({ error: "請填體重" }).min(0.1, "最少 0.1 kg").max(120, "最多 120 kg"),
});
export type WeightPayload = z.infer<typeof schema>;

function WeightForm({ form }: RecordFormProps) {
  return (
    <Field label="體重(kg)" htmlFor="weight-kg" error={payloadError(form, "kg")} hint="到小數點後一位">
      <Input
        id="weight-kg"
        type="number"
        inputMode="decimal"
        step="0.1"
        min="0.1"
        max="120"
        className="h-12 text-base"
        {...form.register("payload.kg", { setValueAs: roundTo1 })}
      />
    </Field>
  );
}

export const weightType: RecordTypeDef<WeightPayload> = {
  code: "weight",
  label: "體重",
  icon: Scale,
  category: "health",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { kg: 1 },
  formDefaults: { kg: undefined },
  Form: WeightForm,
  summary: (r) => `${(r.payload as WeightPayload).kg} kg`,
};
