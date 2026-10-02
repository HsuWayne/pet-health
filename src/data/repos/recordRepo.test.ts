import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { recordRepo } from "@/data/repos/recordRepo";
import type { NewRecord } from "@/data/types";

function rec(petId: string, occurredAt: string, type = "water", extra: Partial<NewRecord> = {}): NewRecord {
  return { petId, type, occurredAt, photoIds: [], payload: { amountMl: 100 }, source: "manual", ...extra };
}

describe("recordRepo", () => {
  beforeEach(async () => {
    await db.records.clear();
  });

  it("listOfType returns the newest records of a type across the given pets", async () => {
    await recordRepo.add(rec("p1", "2026-09-17T01:00:00.000Z", "friend"));
    const newest = await recordRepo.add(rec("p2", "2026-09-19T01:00:00.000Z", "friend"));
    await recordRepo.add(rec("p1", "2026-09-18T01:00:00.000Z", "friend"));
    await recordRepo.add(rec("p1", "2026-09-20T01:00:00.000Z", "water"));
    await recordRepo.add(rec("p3", "2026-09-21T01:00:00.000Z", "friend"));
    const gone = await recordRepo.add(rec("p1", "2026-09-22T01:00:00.000Z", "friend"));
    await recordRepo.softDelete(gone.id);

    const list = await recordRepo.listOfType(["p1", "p2"], "friend", 2);
    expect(list.map((r) => r.occurredAt)).toEqual(["2026-09-19T01:00:00.000Z", "2026-09-18T01:00:00.000Z"]);
    expect(list[0].id).toBe(newest.id);
    expect(await recordRepo.listOfType([], "friend", 5)).toEqual([]);
  });

  it("adds a record and reads it back", async () => {
    const r = await recordRepo.add(rec("p1", "2026-09-17T01:00:00.000Z"));
    expect(r.id).toHaveLength(36);
    expect(await recordRepo.get(r.id)).toEqual(r);
  });

  it("listBetween filters by pet and range, ascending, excluding soft-deleted", async () => {
    await recordRepo.add(rec("p1", "2026-09-17T02:00:00.000Z"));
    const early = await recordRepo.add(rec("p1", "2026-09-17T01:00:00.000Z"));
    await recordRepo.add(rec("p2", "2026-09-17T01:30:00.000Z"));
    const gone = await recordRepo.add(rec("p1", "2026-09-17T03:00:00.000Z"));
    await recordRepo.add(rec("p1", "2026-09-18T01:00:00.000Z"));
    await recordRepo.softDelete(gone.id);

    const p1 = await recordRepo.listBetween("p1", "2026-09-17T00:00:00.000Z", "2026-09-17T23:59:59.999Z");
    expect(p1.map((r) => r.occurredAt)).toEqual(["2026-09-17T01:00:00.000Z", "2026-09-17T02:00:00.000Z"]);
    expect(p1[0].id).toBe(early.id);

    const all = await recordRepo.listBetween(null, "2026-09-17T00:00:00.000Z", "2026-09-17T23:59:59.999Z");
    expect(all.map((r) => r.petId)).toEqual(["p1", "p2", "p1"]);
  });

  it("listRecent returns newest first with limit", async () => {
    for (const h of ["01", "03", "02"]) await recordRepo.add(rec("p1", `2026-09-17T${h}:00:00.000Z`));
    await recordRepo.add(rec("p2", "2026-09-17T04:00:00.000Z"));
    expect((await recordRepo.listRecent("p1", 2)).map((r) => r.occurredAt)).toEqual([
      "2026-09-17T03:00:00.000Z",
      "2026-09-17T02:00:00.000Z",
    ]);
    expect((await recordRepo.listRecent(null, 1))[0].petId).toBe("p2");
  });

  it("listRecent with petIds keeps only those pets in all-pets mode", async () => {
    await recordRepo.add(rec("p1", "2026-09-17T01:00:00.000Z"));
    await recordRepo.add(rec("archived", "2026-09-17T05:00:00.000Z"));
    await recordRepo.add(rec("p2", "2026-09-17T03:00:00.000Z"));
    const list = await recordRepo.listRecent(null, 3, ["p1", "p2"]);
    expect(list.map((r) => r.petId)).toEqual(["p2", "p1"]);
  });

  it("latestOfType uses the compound type index", async () => {
    await recordRepo.add(rec("p1", "2026-09-10T00:00:00.000Z", "weight", { payload: { kg: 10 } }));
    await recordRepo.add(rec("p1", "2026-09-12T00:00:00.000Z", "weight", { payload: { kg: 10.4 } }));
    await recordRepo.add(rec("p1", "2026-09-13T00:00:00.000Z", "water"));
    expect((await recordRepo.latestOfType("p1", "weight"))?.payload).toEqual({ kg: 10.4 });
    expect(await recordRepo.latestOfType("p1", "poop")).toBeUndefined();
  });

  it("rejects a duplicate occurrenceKey but allows many records without one", async () => {
    await recordRepo.add(rec("p1", "2026-09-17T01:00:00.000Z", "water", { occurrenceKey: "s1:2026-09-17:0" }));
    await expect(
      recordRepo.add(rec("p1", "2026-09-17T02:00:00.000Z", "water", { occurrenceKey: "s1:2026-09-17:0" })),
    ).rejects.toThrow();
    await recordRepo.add(rec("p1", "2026-09-17T03:00:00.000Z"));
    await recordRepo.add(rec("p1", "2026-09-17T04:00:00.000Z"));
    expect(await db.records.count()).toBe(3);
  });

  it("update patches payload and softDelete sets deletedAt", async () => {
    const r = await recordRepo.add(rec("p1", "2026-09-17T01:00:00.000Z"));
    await recordRepo.update(r.id, { payload: { amountMl: 250 }, note: "多喝了" });
    const after = await recordRepo.get(r.id);
    expect(after?.payload).toEqual({ amountMl: 250 });
    expect(after?.note).toBe("多喝了");
    await recordRepo.softDelete(r.id);
    expect((await recordRepo.get(r.id))?.deletedAt).toBeTruthy();
    expect(await recordRepo.listRecent("p1", 10)).toEqual([]);
  });

  it("softDelete releases occurrenceKey so the same occurrence can be recorded again", async () => {
    const first = await recordRepo.add(rec("p1", "2026-09-17T01:00:00.000Z", "water", { occurrenceKey: "s1:2026-09-17" }));
    await recordRepo.softDelete(first.id);
    const deleted = await recordRepo.get(first.id);
    expect(Object.hasOwn(deleted!, "occurrenceKey")).toBe(false);
    await expect(recordRepo.add(rec("p1", "2026-09-17T02:00:00.000Z", "water", { occurrenceKey: "s1:2026-09-17" }))).resolves.toBeTruthy();
  });

  it("listByOccurrenceKeys returns live records for exactly those keys", async () => {
    const a = await recordRepo.add(rec("p1", "2026-09-23T00:00:00.000Z", "medication", { occurrenceKey: "s1:2026-09-23:08:00", source: "todo" }));
    await recordRepo.add(rec("p1", "2026-09-23T10:00:00.000Z", "medication", { occurrenceKey: "s1:2026-09-23:18:00", source: "todo" }));
    const gone = await recordRepo.add(rec("p1", "2026-09-22T00:00:00.000Z", "medication", { occurrenceKey: "s1:2026-09-22:08:00", source: "todo" }));
    await recordRepo.softDelete(gone.id);
    const list = await recordRepo.listByOccurrenceKeys(["s1:2026-09-23:08:00", "s1:2026-09-22:08:00", "nope"]);
    expect(list.map((r) => r.id)).toEqual([a.id]);
    expect(await recordRepo.listByOccurrenceKeys([])).toEqual([]);
  });

  it("marks the row dirty on add, update and softDelete", async () => {
    const r = await recordRepo.add(rec("p1", "2026-09-17T01:00:00.000Z"));
    expect(r.dirty).toBe(1);
    await db.records.update(r.id, { dirty: 0 });
    await recordRepo.update(r.id, { note: "x" });
    expect((await db.records.get(r.id))?.dirty).toBe(1);
    await db.records.update(r.id, { dirty: 0 });
    await recordRepo.softDelete(r.id);
    expect((await db.records.get(r.id))?.dirty).toBe(1);
  });
});
