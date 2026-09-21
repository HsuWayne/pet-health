import { Hand, TriangleAlert } from "lucide-react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { ScalePicker } from "@/components/form/ScalePicker";
import { ToggleChips } from "@/components/form/ToggleChips";
import { payloadError } from "@/components/form/formUtils";
import { BODY_PART_GROUPS, ITCH_BANDS, MEDICAL_DISCLAIMER, SKIN_SYMPTOMS } from "./skinCodes";
import type { RecordFormProps, RecordTypeDef } from "./types";

const schema = z.object({
  itchLevel: z.int({ error: "請選搔癢程度" }).min(1).max(10),
  bodyParts: z.array(z.string()),
  symptoms: z.array(z.string()),
});
export type SkinPayload = z.infer<typeof schema>;

export function Disclaimer() {
  return (
    <p role="note" className="flex items-start gap-2 rounded-control bg-muted px-3 py-2 text-xs text-muted-foreground">
      <TriangleAlert size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
      {MEDICAL_DISCLAIMER}
    </p>
  );
}

function SkinForm({ form }: RecordFormProps) {
  return (
    <>
      <Disclaimer />
      <Field label="搔癢程度(1 輕 – 10 重)" error={payloadError(form, "itchLevel")}>
        <Controller
          control={form.control}
          name="payload.itchLevel"
          render={({ field }) => (
            <ScalePicker min={1} max={10} ariaLabel="搔癢程度" labels={ITCH_BANDS} value={field.value as number | undefined} onChange={field.onChange} />
          )}
        />
      </Field>
      <Controller
        control={form.control}
        name="payload.bodyParts"
        render={({ field }) => (
          <div className="space-y-3">
            {BODY_PART_GROUPS.map((group) => (
              <Field key={group.label} label={`部位 · ${group.label}`}>
                <ToggleChips
                  ariaLabel={`部位 ${group.label}`}
                  options={group.parts.map((p) => ({ value: p.code, label: p.label }))}
                  value={(field.value as string[] | undefined) ?? []}
                  onChange={field.onChange}
                />
              </Field>
            ))}
          </div>
        )}
      />
      <Field label="症狀">
        <Controller
          control={form.control}
          name="payload.symptoms"
          render={({ field }) => (
            <ToggleChips
              ariaLabel="症狀"
              options={SKIN_SYMPTOMS.map((s) => ({ value: s.code, label: s.label }))}
              value={(field.value as string[] | undefined) ?? []}
              onChange={field.onChange}
            />
          )}
        />
      </Field>
    </>
  );
}

export const skinType: RecordTypeDef<SkinPayload> = {
  code: "skin",
  label: "皮膚",
  icon: Hand,
  category: "health",
  species: ["dog", "cat"],
  payloadSchema: schema,
  defaultPayload: { itchLevel: 1, bodyParts: [], symptoms: [] },
  formDefaults: { itchLevel: undefined },
  Form: SkinForm,
  summary: (r) => {
    const p = r.payload as SkinPayload;
    const parts = p.bodyParts.length ? ` · ${p.bodyParts.length} 個部位` : "";
    return `搔癢 ${p.itchLevel}/10${parts}`;
  },
};
