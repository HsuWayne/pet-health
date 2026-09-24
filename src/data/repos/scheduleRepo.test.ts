import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { scheduleRepo } from "@/data/repos/scheduleRepo";
import type { NewSchedule } from "@/data/types";

function sched(petId: string, extra: Partial<NewSchedule> = {}): NewSchedule {
  return { petId, recordType: "medication", title: "藥", rule: { kind: "daily", times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01", ...extra };
}

const tick = () => new Promise((r) => setTimeout(r, 2));

describe("scheduleRepo", () => {
  beforeEach(async () => {
    await db.schedules.clear();
  });

  it("adds a schedule and reads it back", async () => {
    const s = await scheduleRepo.add(sched("p1"));
    expect(s.id).toHaveLength(36);
    expect(await scheduleRepo.get(s.id)).toEqual(s);
  });

  it("listActive filters by pet, active and deleted; listAll keeps inactive", async () => {
    const a = await scheduleRepo.add(sched("p1"));
    await tick();
    const b = await scheduleRepo.add(sched("p1", { active: false }));
    await tick();
    await scheduleRepo.add(sched("p2"));
    await tick();
    const gone = await scheduleRepo.add(sched("p1"));
    await scheduleRepo.softDelete(gone.id);

    expect((await scheduleRepo.listActive("p1")).map((s) => s.id)).toEqual([a.id]);
    expect((await scheduleRepo.listActive(null)).map((s) => s.petId)).toEqual(["p1", "p2"]);
    expect((await scheduleRepo.listAll("p1")).map((s) => s.id)).toEqual([a.id, b.id]);
  });

  it("update removes an optional field set to undefined", async () => {
    const s = await scheduleRepo.add(sched("p1", { endDate: "2026-12-31", payloadTemplate: { name: "x" } }));
    await scheduleRepo.update(s.id, { endDate: undefined, payloadTemplate: undefined, title: "新" });
    const row = await scheduleRepo.get(s.id);
    expect(row?.title).toBe("新");
    expect(row).not.toHaveProperty("endDate");
    expect(row).not.toHaveProperty("payloadTemplate");
    expect(row!.updatedAt > s.updatedAt || row!.updatedAt === s.updatedAt).toBe(true);
  });

  it("marks the row dirty on add, update and softDelete", async () => {
    const s = await scheduleRepo.add(sched("p1"));
    expect(s.dirty).toBe(1);
    await db.schedules.update(s.id, { dirty: 0 });
    await scheduleRepo.update(s.id, { title: "新" });
    expect((await db.schedules.get(s.id))?.dirty).toBe(1);
    await db.schedules.update(s.id, { dirty: 0 });
    await scheduleRepo.softDelete(s.id);
    expect((await db.schedules.get(s.id))?.dirty).toBe(1);
  });
});
