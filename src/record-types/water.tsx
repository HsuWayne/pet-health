import { GlassWater } from "lucide-react";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { payloadError, toIntOrUndefined } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import type { RecordFormProps, RecordTypeDef } from "./types";

const PRESETS = [50, 100, 200, 300];

const schema = z.object({
  amountMl: z.int({ error: "請填整數毫升" }).min(1, "最少 1 ml").max(5000, "最多 5000 ml"),
});
export type WaterPayload = z.infer<typeof schema>;

function WaterForm({ form }: RecordFormProps) {
  return (
    <Field label="飲水量(ml)" htmlFor="water-ml" error={payloadError(form, "amountMl")}>
      <Input
        id="water-ml"
        type="number"
        inputMode="numeric"
        min="1"
        max="5000"
        step="1"
        className="h-12 text-base"
        {...form.register("payload.amountMl", { setValueAs: toIntOrUndefined })}
      />
      <div className="mt-2 flex gap-2">
        {PRESETS.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => form.setValue("payload.amountMl", v, { shouldValidate: true, shouldDirty: true })}
            className="min-h-11 flex-1 cursor-pointer rounded-pill border border-border bg-card text-sm font-semibold transition-colors active:bg-muted"
          >
            {v}
          </button>
        ))}
      </div>
    </Field>
  );
}

export const waterType: RecordTypeDef<WaterPayload> = {
  code: "water",
  label: "飲水",
  icon: GlassWater,
  category: "feeding",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { amountMl: 100 },
  Form: WaterForm,
  summary: (r) => `${(r.payload as WaterPayload).amountMl} ml`,
};
