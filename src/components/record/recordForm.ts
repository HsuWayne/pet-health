import { z, type ZodType } from "zod";
import type { NewRecord, PetRecord } from "@/data/types";
import { fromLocalInputValue, nowIso, toLocalInputValue } from "@/domain/time";
import type { RecordFormValues, RecordTypeDef } from "@/record-types";

export function buildRecordFormSchema(def: RecordTypeDef): ZodType<RecordFormValues, RecordFormValues> {
  const note = def.noteRequired ? z.string().trim().min(1, "請填內容").max(500, "最多 500 字") : z.string().trim().max(500, "最多 500 字").optional();
  return z
    .object({
      occurredAt: z.string().min(1, "請選時間"),
      endedAt: z.string().optional(),
      note,
      payload: def.payloadSchema,
    })
    .refine((v) => !def.hasDuration || !v.endedAt || v.endedAt >= v.occurredAt, { path: ["endedAt"], message: "結束時間要晚於開始時間" }) as unknown as ZodType<RecordFormValues, RecordFormValues>;
}

export function initialFormValues(def: RecordTypeDef, record?: PetRecord): RecordFormValues {
  if (record) {
    return {
      occurredAt: toLocalInputValue(record.occurredAt),
      endedAt: record.endedAt ? toLocalInputValue(record.endedAt) : "",
      note: record.note ?? "",
      payload: { ...record.payload },
    };
  }
  return {
    occurredAt: toLocalInputValue(nowIso()),
    endedAt: "",
    note: "",
    payload: { ...def.defaultPayload, ...def.formDefaults },
  };
}

export function toNewRecord(values: RecordFormValues, def: RecordTypeDef, petId: string, photoIds: string[]): NewRecord {
  const note = values.note?.trim();
  const endedAt = def.hasDuration && values.endedAt ? fromLocalInputValue(values.endedAt) : undefined;
  const record: NewRecord = {
    petId,
    type: def.code,
    occurredAt: fromLocalInputValue(values.occurredAt),
    photoIds,
    payload: values.payload,
    source: "manual",
  };
  if (endedAt) record.endedAt = endedAt;
  if (note) record.note = note;
  return record;
}

/**
 * The fields an edit may change. `source`, `petId`, `type` and `occurrenceKey` stay as
 * stored, so editing an imported or todo-generated record keeps its origin. `endedAt`
 * and `note` may be undefined: Dexie's `update` then removes them from the row.
 */
export function editPatch(data: NewRecord): Partial<NewRecord> {
  return { occurredAt: data.occurredAt, endedAt: data.endedAt, note: data.note, payload: data.payload, photoIds: data.photoIds };
}
