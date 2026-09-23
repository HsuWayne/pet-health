import type { PetRecord } from "@/data/types";
import type { RecordTypeDef } from "@/record-types";

/** A summary that throws (payload from an older build, a bad import) must not take the whole list down. */
export function summaryText(def: RecordTypeDef | undefined, record: PetRecord): string {
  if (!def) return record.type;
  try {
    return def.summary(record);
  } catch {
    return "無法顯示摘要";
  }
}
