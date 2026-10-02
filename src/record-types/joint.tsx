import { Bone } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { ScalePicker } from "@/components/form/ScalePicker";
import { ToggleChips } from "@/components/form/ToggleChips";
import { payloadError } from "@/components/form/formUtils";
import type { RecordFormProps, RecordTypeDef } from "./types";

export const LIMP_LABELS = ["正常", "輕微", "明顯", "不敢著地"];
const LIMBS = [
  { code: "lf", label: "左前" },
  { code: "rf", label: "右前" },
  { code: "lh", label: "左後" },
  { code: "rh", label: "右後" },
];
const limbLabelByCode = new Map(LIMBS.map((l) => [l.code, l.label] as const));

export function limbLabel(code: string): string {
  return limbLabelByCode.get(code) ?? code;
}

const schema = z
  .object({
    limpScore: z.int({ error: "請選跛行程度" }).min(0).max(3),
    affectedLimbs: z.array(z.string()),
  })
  .refine((v) => v.limpScore === 0 || v.affectedLimbs.length > 0, { path: ["affectedLimbs"], message: "請選受影響的腳" });
export type JointPayload = z.infer<typeof schema>;

function JointForm({ form }: RecordFormProps) {
  return (
    <>
      <Field label="跛行程度(0 正常 – 3 不敢著地)" error={payloadError(form, "limpScore")}>
        <Controller
          control={form.control}
          name="payload.limpScore"
          render={({ field }) => (
            <ScalePicker
              min={0}
              max={3}
              ariaLabel="跛行程度"
              labels={LIMP_LABELS.map((text, i) => ({ from: i, to: i, text }))}
              value={field.value as number | undefined}
              onChange={field.onChange}
            />
          )}
        />
      </Field>
      <Field label="受影響的腳" error={payloadError(form, "affectedLimbs")}>
        <Controller
          control={form.control}
          name="payload.affectedLimbs"
          render={({ field }) => (
            <ToggleChips ariaLabel="受影響的腳" options={LIMBS.map((l) => ({ value: l.code, label: l.label }))} value={(field.value as string[] | undefined) ?? []} onChange={field.onChange} />
          )}
        />
      </Field>
    </>
  );
}

export const jointType: RecordTypeDef<JointPayload> = {
  code: "joint",
  label: "關節",
  icon: Bone,
  category: "health",
  species: ["dog"],
  payloadSchema: schema,
  defaultPayload: { limpScore: 0, affectedLimbs: [] },
  formDefaults: { limpScore: undefined },
  Form: JointForm,
  summary: (r) => {
    const p = r.payload as JointPayload;
    if (p.limpScore === 0) return "正常";
    const limbs = p.affectedLimbs.map(limbLabel).join("、");
    return `跛行 ${LIMP_LABELS[p.limpScore] ?? p.limpScore} · ${limbs}`;
  },
};
