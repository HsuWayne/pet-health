import { Droplet } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { emptyToUndefined, payloadError } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import type { RecordFormProps, RecordTypeDef } from "./types";

const FREQ = ["normal", "more", "less"] as const;
export const PEE_FREQUENCY_LABEL: Record<(typeof FREQ)[number], string> = { normal: "正常", more: "偏多", less: "偏少" };

const schema = z.object({
  frequency: z.enum(FREQ, { error: "請選頻率" }),
  color: z.string().trim().max(20, "最多 20 字").optional(),
});
export type PeePayload = z.infer<typeof schema>;

function PeeForm({ form }: RecordFormProps) {
  return (
    <>
      <Field label="頻率" error={payloadError(form, "frequency")}>
        <Controller
          control={form.control}
          name="payload.frequency"
          render={({ field }) => (
            <ChoiceChips
              ariaLabel="頻率"
              options={FREQ.map((f) => ({ value: f, label: PEE_FREQUENCY_LABEL[f] }))}
              value={field.value as (typeof FREQ)[number] | undefined}
              onChange={field.onChange}
            />
          )}
        />
      </Field>
      <Field label="顏色(可留空)" htmlFor="pee-color" error={payloadError(form, "color")}>
        <Input id="pee-color" className="h-12 text-base" placeholder="淡黃、深黃、帶血…" {...form.register("payload.color", { setValueAs: emptyToUndefined })} />
      </Field>
    </>
  );
}

export const peeType: RecordTypeDef<PeePayload> = {
  code: "pee",
  label: "尿尿",
  icon: Droplet,
  category: "health",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { frequency: "normal" },
  Form: PeeForm,
  summary: (r) => {
    const p = r.payload as PeePayload;
    return `頻率${PEE_FREQUENCY_LABEL[p.frequency]}${p.color ? ` · ${p.color}` : ""}`;
  },
};
