import { recordRepo } from "@/data/repos/recordRepo";
import type { Schedule } from "@/data/types";
import { occurrenceIso } from "@/domain/schedule/occurrences";
import type { RecordTypeDef } from "@/record-types/types";

export type CompleteResult = "created" | "exists" | "invalid-template";

type TypeBits = Pick<RecordTypeDef, "payloadSchema" | "defaultPayload">;

export const todoRepo = {
  /**
   * Tick: create the record for one schedule occurrence. The unique occurrenceKey index
   * turns a double tap into "exists". A template the type's schema rejects creates nothing.
   */
  async complete(item: { key: string; dayKey: string; time?: string }, schedule: Schedule, def: TypeBits): Promise<CompleteResult> {
    if (!item.time) return "invalid-template";
    const parsed = def.payloadSchema.safeParse({ ...def.defaultPayload, ...schedule.payloadTemplate });
    if (!parsed.success) return "invalid-template";
    try {
      await recordRepo.add({
        petId: schedule.petId,
        type: schedule.recordType,
        occurredAt: occurrenceIso(item.dayKey, item.time),
        photoIds: [],
        payload: parsed.data as Record<string, unknown>,
        source: "todo",
        scheduleId: schedule.id,
        occurrenceKey: item.key,
      });
      return "created";
    } catch (err) {
      if (err instanceof Error && err.name === "ConstraintError") return "exists";
      throw err;
    }
  },
  /** Untick: soft-delete the record, which also frees the occurrenceKey. */
  async uncomplete(item: { recordId?: string }): Promise<void> {
    if (!item.recordId) return;
    if (!(await recordRepo.get(item.recordId))) return;
    await recordRepo.softDelete(item.recordId);
  },
};
