import { describe, expect, it } from "vitest";
import type { PetRecord } from "@/data/types";
import { getRecordType } from "@/record-types";
import { buildRecordFormSchema, editPatch, initialFormValues, toNewRecord } from "@/components/record/recordForm";

const water = getRecordType("water")!;
const note = getRecordType("note")!;
const outing = getRecordType("outing")!;

describe("record form helpers", () => {
  it("initial values use defaultPayload overlaid with formDefaults", () => {
    const weight = getRecordType("weight")!;
    const v = initialFormValues(weight);
    expect(v.payload).toEqual({ kg: undefined });
    expect(v.occurredAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(v.note).toBe("");
  });

  it("initial values from an existing record", () => {
    const record: PetRecord = {
      id: "r", petId: "p", type: "water", occurredAt: new Date(2026, 8, 17, 8, 5).toISOString(), note: "hi",
      photoIds: [], payload: { amountMl: 150 }, source: "manual", createdAt: "", updatedAt: "",
      dirty: 0,
    };
    const v = initialFormValues(water, record);
    expect(v).toEqual({ occurredAt: "2026-09-17T08:05", endedAt: "", note: "hi", payload: { amountMl: 150 } });
  });

  it("schema requires note text only for note-type", () => {
    const base = { occurredAt: "2026-09-17T08:05", endedAt: "", note: "", payload: {} };
    expect(buildRecordFormSchema(note).safeParse(base).success).toBe(false);
    expect(buildRecordFormSchema(note).safeParse({ ...base, note: "今天很乖" }).success).toBe(true);
    expect(buildRecordFormSchema(water).safeParse({ ...base, payload: { amountMl: 100 } }).success).toBe(true);
  });

  it("schema rejects endedAt before occurredAt for duration types", () => {
    const v = { occurredAt: "2026-09-17T08:05", endedAt: "2026-09-17T08:00", note: "", payload: { activity: "walk" } };
    const r = buildRecordFormSchema(outing).safeParse(v);
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].path).toEqual(["endedAt"]);
    expect(buildRecordFormSchema(outing).safeParse({ ...v, endedAt: "2026-09-17T09:00" }).success).toBe(true);
    expect(buildRecordFormSchema(outing).safeParse({ ...v, endedAt: "" }).success).toBe(true);
  });

  it("toNewRecord converts local times to ISO and drops empty optionals", () => {
    const r = toNewRecord({ occurredAt: "2026-09-17T08:05", endedAt: "", note: "  ", payload: { amountMl: 100 } }, water, "pet-1", ["ph1"]);
    expect(r).toEqual({
      petId: "pet-1", type: "water", occurredAt: new Date(2026, 8, 17, 8, 5).toISOString(), photoIds: ["ph1"], payload: { amountMl: 100 }, source: "manual",
    });
    const o = toNewRecord({ occurredAt: "2026-09-17T08:05", endedAt: "2026-09-17T09:00", note: "海邊", payload: { activity: "walk" } }, outing, "pet-1", []);
    expect(o.endedAt).toBe(new Date(2026, 8, 17, 9, 0).toISOString());
    expect(o.note).toBe("海邊");
  });

  it("editPatch carries only the editable fields, never the record identity or source", () => {
    const data = toNewRecord({ occurredAt: "2026-09-17T08:05", endedAt: "", note: "", payload: { amountMl: 100 } }, water, "pet-1", ["ph1"]);
    const patch = editPatch(data);
    expect(Object.keys(patch).sort()).toEqual(["endedAt", "note", "occurredAt", "payload", "photoIds"]);
    for (const key of ["source", "petId", "type", "occurrenceKey"]) expect(Object.hasOwn(patch, key)).toBe(false);
    expect(patch.occurredAt).toBe(data.occurredAt);
    expect(patch.photoIds).toEqual(["ph1"]);
    // Cleared optionals stay present as undefined so Dexie removes them from the row.
    expect(patch.endedAt).toBeUndefined();
    expect(patch.note).toBeUndefined();
  });
});
