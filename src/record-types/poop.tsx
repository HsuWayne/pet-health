import { Toilet } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { ScalePicker } from "@/components/form/ScalePicker";
import { emptyToUndefined, payloadError } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { RecordFormProps, RecordTypeDef } from "./types";

const schema = z.object({
  consistency: z.int({ error: "請選硬度" }).min(1).max(7),
  color: z.string().trim().max(20, "最多 20 字").optional(),
  abnormal: z.boolean(),
});
export type PoopPayload = z.infer<typeof schema>;

const CONSISTENCY_BANDS = [
  { from: 1, to: 2, text: "1–2:偏硬、顆粒狀" },
  { from: 3, to: 4, text: "3–4:成形、正常" },
  { from: 5, to: 7, text: "5–7:偏軟到水狀" },
];

function PoopForm({ form }: RecordFormProps) {
  return (
    <>
      <Field label="硬度(1 硬 – 7 水)" error={payloadError(form, "consistency")}>
        <Controller
          control={form.control}
          name="payload.consistency"
          render={({ field }) => (
            <ScalePicker min={1} max={7} ariaLabel="硬度" labels={CONSISTENCY_BANDS} value={field.value as number | undefined} onChange={field.onChange} />
          )}
        />
      </Field>
      <Field label="顏色(可留空)" htmlFor="poop-color" error={payloadError(form, "color")}>
        <Input id="poop-color" className="h-12 text-base" placeholder="褐、黑、帶血…" {...form.register("payload.color", { setValueAs: emptyToUndefined })} />
      </Field>
      <Controller
        control={form.control}
        name="payload.abnormal"
        render={({ field }) => (
          <label className="flex min-h-11 cursor-pointer items-center justify-between rounded-control bg-muted px-4">
            <span className="text-sm font-semibold">有異常(帶血、黏液、寄生蟲…)</span>
            <Switch checked={Boolean(field.value)} onCheckedChange={field.onChange} aria-label="有異常" />
          </label>
        )}
      />
    </>
  );
}

export const poopType: RecordTypeDef<PoopPayload> = {
  code: "poop",
  label: "大便",
  icon: Toilet,
  category: "health",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { consistency: 4, abnormal: false },
  Form: PoopForm,
  summary: (r) => {
    const p = r.payload as PoopPayload;
    return `硬度 ${p.consistency}/7${p.abnormal ? " · 異常" : ""}`;
  },
};
