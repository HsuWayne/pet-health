import { Stethoscope } from "lucide-react";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { emptyToUndefined, payloadError, toIntOrUndefined } from "@/components/form/formUtils";
import { RecentValues } from "@/components/form/RecentValues";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { RecordFormProps, RecordTypeDef } from "./types";

const schema = z.object({
  clinic: z.string().trim().min(1, "請填醫院").max(60, "最多 60 字"),
  reason: z.string().trim().min(1, "請填原因").max(120, "最多 120 字"),
  diagnosis: z.string().trim().max(300, "最多 300 字").optional(),
  // The expense tab derives a medical expense from cost at read time (src/domain/expense/).
  cost: z.int({ error: "請填整數金額" }).min(0, "不可為負").optional(),
});
export type VetVisitPayload = z.infer<typeof schema>;

function VetVisitForm({ form }: RecordFormProps) {
  return (
    <>
      <Field label="醫院" htmlFor="vet-clinic" error={payloadError(form, "clinic")}>
        <Input id="vet-clinic" className="h-12 text-base" {...form.register("payload.clinic")} />
        <RecentValues form={form} name="payload.clinic" type="vet_visit" field="clinic" label="以前記過的醫院" />
      </Field>
      <Field label="原因" htmlFor="vet-reason" error={payloadError(form, "reason")}>
        <Input id="vet-reason" className="h-12 text-base" placeholder="回診、皮膚紅腫、年度健檢…" {...form.register("payload.reason")} />
      </Field>
      <Field label="診斷 / 醫囑(可留空)" htmlFor="vet-diagnosis" error={payloadError(form, "diagnosis")}>
        <Textarea id="vet-diagnosis" rows={3} className="text-base" {...form.register("payload.diagnosis", { setValueAs: emptyToUndefined })} />
      </Field>
      <Field label="費用(元,可留空)" htmlFor="vet-cost" error={payloadError(form, "cost")}>
        <Input
          id="vet-cost"
          type="number"
          inputMode="numeric"
          min="0"
          step="1"
          className="h-12 text-base"
          {...form.register("payload.cost", { setValueAs: toIntOrUndefined })}
        />
      </Field>
    </>
  );
}

export const vetVisitType: RecordTypeDef<VetVisitPayload> = {
  code: "vet_visit",
  label: "就醫",
  icon: Stethoscope,
  category: "medical",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { clinic: "動物醫院", reason: "就診" },
  formDefaults: { clinic: "", reason: "" },
  Form: VetVisitForm,
  summary: (r) => {
    const p = r.payload as VetVisitPayload;
    return `${p.clinic}:${p.reason}`;
  },
};
