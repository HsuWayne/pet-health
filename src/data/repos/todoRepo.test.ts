import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { db } from "@/data/db";
import { recordRepo } from "@/data/repos/recordRepo";
import { todoRepo } from "@/data/repos/todoRepo";
import type { Schedule } from "@/data/types";
import { dayKey, timeLabel } from "@/domain/time";

const def = { payloadSchema: z.object({ name: z.string().min(1), dose: z.number().optional() }), defaultPayload: { name: "藥物" } };
const schedule: Schedule = {
  id: "s1", petId: "p1", recordType: "medication", title: "心絲蟲", rule: { kind: "daily", times: ["08:00"] },
  alertMinutesBefore: 0, active: true, startDate: "2026-09-01", createdAt: "", updatedAt: "",
  dirty: 0,
};
const item = { key: "s1:2026-09-23:08:00", dayKey: "2026-09-23", time: "08:00" };

describe("todoRepo", () => {
  beforeEach(async () => {
    await db.records.clear();
  });

  it("complete creates a todo record with the merged payload at the scheduled time", async () => {
    expect(await todoRepo.complete(item, { ...schedule, payloadTemplate: { dose: 1 } }, def)).toBe("created");
    const [r] = await recordRepo.listByOccurrenceKeys([item.key]);
    expect(r.source).toBe("todo");
    expect(r.scheduleId).toBe("s1");
    expect(r.payload).toEqual({ name: "藥物", dose: 1 });
    expect(dayKey(r.occurredAt)).toBe("2026-09-23");
    expect(timeLabel(r.occurredAt)).toBe("08:00");
    expect(r.photoIds).toEqual([]);
  });

  it("complete twice returns exists and keeps one record", async () => {
    await todoRepo.complete(item, schedule, def);
    expect(await todoRepo.complete(item, schedule, def)).toBe("exists");
    expect(await db.records.count()).toBe(1);
  });

  it("complete refuses a template the schema rejects", async () => {
    expect(await todoRepo.complete(item, { ...schedule, payloadTemplate: { name: "" } }, def)).toBe("invalid-template");
    expect(await db.records.count()).toBe(0);
  });

  it("uncomplete soft-deletes the record and tolerates a missing one", async () => {
    await todoRepo.complete(item, schedule, def);
    const [r] = await recordRepo.listByOccurrenceKeys([item.key]);
    await todoRepo.uncomplete({ recordId: r.id });
    expect(await recordRepo.listByOccurrenceKeys([item.key])).toEqual([]);
    await expect(todoRepo.uncomplete({ recordId: "missing" })).resolves.toBeUndefined();
    await expect(todoRepo.uncomplete({})).resolves.toBeUndefined();
    // The key is free again after an uncheck.
    expect(await todoRepo.complete(item, schedule, def)).toBe("created");
  });
});
