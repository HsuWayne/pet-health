import { Activity } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { ScalePicker } from "@/components/form/ScalePicker";
import { emptyToUndefined, payloadError, toIntOrUndefined } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import type { RecordFormProps, RecordTypeDef } from "./types";

/** Index = level; 0 is unused. */
const LEVEL_LABELS = ["", "差", "普通", "正常"];
const LEVEL_BANDS = [1, 2, 3].map((n) => ({ from: n, to: n, text: LEVEL_LABELS[n] }));

const schema = z.object({
  appetite: z.int({ error: "請選食慾" }).min(1).max(3),
  energy: z.int({ error: "請選精神" }).min(1).max(3),
  vomitCount: z.int({ error: "請填 0 到 20" }).min(0, "請填 0 到 20").max(20, "請填 0 到 20"),
  other: z.string().trim().max(100, "最多 100 字").optional(),
});
export type ConditionPayload = z.infer<typeof schema>;

function ConditionForm({ form }: RecordFormProps) {
  return (
    <>
      <Field label="食慾(1 差 – 3 正常)" error={payloadError(form, "appetite")}>
        <Controller
          control={form.control}
          name="payload.appetite"
          render={({ field }) => <ScalePicker min={1} max={3} ariaLabel="食慾" labels={LEVEL_BANDS} value={field.value as number | undefined} onChange={field.onChange} />}
        />
      </Field>
      <Field label="精神(1 差 – 3 正常)" error={payloadError(form, "energy")}>
        <Controller
          control={form.control}
          name="payload.energy"
          render={({ field }) => <ScalePicker min={1} max={3} ariaLabel="精神" labels={LEVEL_BANDS} value={field.value as number | undefined} onChange={field.onChange} />}
        />
      </Field>
      <Field label="嘔吐次數(沒有填 0)" htmlFor="condition-vomit" error={payloadError(form, "vomitCount")}>
        <Input
          id="condition-vomit"
          type="number"
          inputMode="numeric"
          min="0"
          max="20"
          step="1"
          className="h-12 text-base"
          {...form.register("payload.vomitCount", { setValueAs: toIntOrUndefined })}
        />
      </Field>
      <Field label="其他症狀(可留空)" htmlFor="condition-other" error={payloadError(form, "other")}>
        <Input id="condition-other" className="h-12 text-base" placeholder="拉肚子、咳嗽…" {...form.register("payload.other", { setValueAs: emptyToUndefined })} />
      </Field>
    </>
  );
}

export const conditionType: RecordTypeDef<ConditionPayload> = {
  code: "condition",
  label: "精神食慾",
  icon: Activity,
  category: "health",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { appetite: 3, energy: 3, vomitCount: 0 },
  Form: ConditionForm,
  summary: (r) => {
    const p = r.payload as ConditionPayload;
    const parts = [`食慾 ${LEVEL_LABELS[p.appetite] ?? p.appetite}`, `精神 ${LEVEL_LABELS[p.energy] ?? p.energy}`];
    if (p.vomitCount > 0) parts.push(`嘔吐 ${p.vomitCount} 次`);
    if (p.other) parts.push(p.other);
    return parts.join(" · ");
  },
};
