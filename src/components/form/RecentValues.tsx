import { useWatch } from "react-hook-form";
import { useRecentValues } from "@/hooks/useRecentValues";
import type { RecordForm } from "@/record-types/types";

interface RecentValuesProps {
  form: RecordForm;
  /** The form field the chips fill, e.g. "payload.clinic". */
  name: `payload.${string}`;
  /** Record type and payload field the values are read from. */
  type: string;
  field: string;
  /** Limit the history to one pet; omitted = every active pet. */
  petId?: string;
  /** Group label, e.g. 以前記過的醫院. */
  label: string;
}

/** Values the user typed in earlier records of this type, as tap-to-fill chips under a text field. */
export function RecentValues({ form, name, type, field, petId, label }: RecentValuesProps) {
  const current = useWatch({ control: form.control, name });
  const values = useRecentValues(type, field, petId).filter((v) => v !== (typeof current === "string" ? current.trim() : current));
  if (values.length === 0) return null;
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {values.map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => form.setValue(name, v, { shouldDirty: true, shouldValidate: true })}
          className="min-h-11 cursor-pointer rounded-pill border border-border bg-card px-4 text-sm font-semibold text-foreground active:bg-muted"
        >
          {v}
        </button>
      ))}
    </div>
  );
}
