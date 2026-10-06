import { Bug, type LucideIcon, ShieldPlus, Syringe } from "lucide-react";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { emptyToUndefined, payloadError } from "@/components/form/formUtils";
import { RecentValues } from "@/components/form/RecentValues";
import { Input } from "@/components/ui/input";
import type { RecordFormProps, RecordTypeDef } from "./types";

const schema = z.object({
  product: z.string().trim().max(40, "最多 40 字").optional(),
});
export type ProductPayload = z.infer<typeof schema>;

interface ProductTypeOptions {
  code: string;
  label: string;
  icon: LucideIcon;
  suggestSchedule: "monthly" | "yearly";
  placeholder: string;
}

/** Preventive treatments that only record which product was used. */
function productType(o: ProductTypeOptions): RecordTypeDef<ProductPayload> {
  const inputId = `${o.code}-product`;
  function ProductForm({ form, petId }: RecordFormProps) {
    return (
      <Field label="產品(可留空)" htmlFor={inputId} error={payloadError(form, "product")}>
        <Input id={inputId} className="h-12 text-base" placeholder={o.placeholder} {...form.register("payload.product", { setValueAs: emptyToUndefined })} />
        <RecentValues form={form} name="payload.product" type={o.code} field="product" petId={petId} label="以前記過的產品" />
      </Field>
    );
  }
  return {
    code: o.code,
    label: o.label,
    icon: o.icon,
    category: "medical",
    species: ["dog", "cat"],
    payloadSchema: schema,
    defaultPayload: {},
    suggestSchedule: o.suggestSchedule,
    Form: ProductForm,
    summary: (r) => (r.payload as ProductPayload).product || "已完成",
  };
}

export const dewormingType = productType({ code: "deworming", label: "驅蟲", icon: Bug, suggestSchedule: "monthly", placeholder: "一錠除、全能狗 S…" });
export const rabiesVaccineType = productType({ code: "rabies_vaccine", label: "狂犬病疫苗", icon: Syringe, suggestSchedule: "yearly", placeholder: "疫苗廠牌" });
export const comboVaccineType = productType({ code: "combo_vaccine", label: "多合一疫苗", icon: ShieldPlus, suggestSchedule: "yearly", placeholder: "八合一、五合一…" });
