import { Footprints } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { ChoiceChips } from "@/components/form/ChoiceChips";
import { Field } from "@/components/form/Field";
import { payloadError, toIntOrUndefined } from "@/components/form/formUtils";
import { Input } from "@/components/ui/input";
import { durationText } from "@/domain/time";
import type { RecordFormProps, RecordTypeDef } from "./types";

export const ACTIVITY_PRESETS = [
  { value: "walk", label: "散步" },
  { value: "swim", label: "游泳" },
  { value: "hike", label: "爬山" },
  { value: "restaurant", label: "餐廳" },
  { value: "camp", label: "露營" },
];

export function activityLabel(code: string): string {
  return ACTIVITY_PRESETS.find((p) => p.value === code)?.label ?? code;
}

const schema = z.object({
  activity: z.string().trim().min(1, "請選或填活動").max(20, "最多 20 字"),
  distanceM: z.int({ error: "請填整數公尺" }).min(0, "不可為負").optional(),
});
export type OutingPayload = z.infer<typeof schema>;

function OutingForm({ form }: RecordFormProps) {
  const activity = form.watch("payload.activity") as string | undefined;
  const isPreset = ACTIVITY_PRESETS.some((p) => p.value === activity);
  return (
    <>
      <Field label="活動" error={payloadError(form, "activity")}>
        <Controller
          control={form.control}
          name="payload.activity"
          render={({ field }) => (
            <ChoiceChips
              ariaLabel="活動"
              options={ACTIVITY_PRESETS}
              value={isPreset ? (field.value as string) : undefined}
              onChange={(v) => field.onChange(v ?? "")}
            />
          )}
        />
        <Input
          aria-label="自訂活動"
          placeholder="或自己填,例如:看海"
          className="mt-2 h-12 text-base"
          value={isPreset ? "" : (activity ?? "")}
          onChange={(e) => form.setValue("payload.activity", e.target.value, { shouldDirty: true, shouldValidate: true })}
        />
      </Field>
      <Field label="距離(公尺,可留空)" htmlFor="outing-distance" error={payloadError(form, "distanceM")}>
        <Input
          id="outing-distance"
          type="number"
          inputMode="numeric"
          min="0"
          step="1"
          className="h-12 text-base"
          {...form.register("payload.distanceM", { setValueAs: toIntOrUndefined })}
        />
      </Field>
    </>
  );
}

export const outingType: RecordTypeDef<OutingPayload> = {
  code: "outing",
  label: "出去玩",
  icon: Footprints,
  category: "activity",
  species: ["dog"],
  hasDuration: true,
  payloadSchema: schema,
  defaultPayload: { activity: "walk" },
  Form: OutingForm,
  summary: (r) => {
    const p = r.payload as OutingPayload;
    const parts = [activityLabel(p.activity)];
    if (r.endedAt) {
      const d = durationText(r.occurredAt, r.endedAt);
      if (d) parts.push(d);
    }
    if (p.distanceM !== undefined && p.distanceM > 0) parts.push(`${(p.distanceM / 1000).toFixed(1)} km`);
    return parts.join(" · ");
  },
};
