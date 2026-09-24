import { describe, expect, it } from "vitest";
import type { Pet, PetRecord, Schedule } from "@/data/types";
import { buildTodos, dueScheduleCount, expectedKeys, nextDueAt, todoWindow } from "@/domain/todo/buildTodos";

const pet = (id: string, extra: Partial<Pet> = {}): Pet => ({ id, name: id === "p1" ? "小黑" : "咪咪", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], createdAt: "", updatedAt: "", dirty: 0, ...extra });
const sched = (id: string, petId: string, extra: Partial<Schedule> = {}): Schedule => ({
  id, petId, recordType: "medication", title: "藥", rule: { kind: "daily", times: ["08:00", "18:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01", createdAt: "", updatedAt: "", dirty: 0, ...extra,
});
const rec = (id: string, occurrenceKey: string, type = "medication"): PetRecord => ({ id, petId: "p1", type, occurredAt: "2026-09-22T00:00:00.000Z", photoIds: [], payload: {}, source: "todo", occurrenceKey, createdAt: "", updatedAt: "", dirty: 0 });
const base = { pets: [pet("p1")], records: [] as PetRecord[], today: "2026-09-23", lastBackupAt: "2026-09-20T00:00:00.000Z" };

describe("todoWindow / expectedKeys", () => {
  it("window is the 7 days before today plus today", () => {
    expect(todoWindow("2026-10-03")).toEqual(["2026-09-26", "2026-09-27", "2026-09-28", "2026-09-29", "2026-09-30", "2026-10-01", "2026-10-02", "2026-10-03"]);
  });
  it("expectedKeys expands every schedule over every day", () => {
    expect(expectedKeys([sched("s1", "p1")], ["2026-09-22", "2026-09-23"])).toEqual(["s1:2026-09-22:08:00", "s1:2026-09-22:18:00", "s1:2026-09-23:08:00", "s1:2026-09-23:18:00"]);
  });
});

describe("buildTodos", () => {
  it("marks done by key, overdue for past unfinished items, sorted by day then time", () => {
    const items = buildTodos({ ...base, schedules: [sched("s1", "p1")], records: [rec("r1", "s1:2026-09-22:08:00")], days: ["2026-09-22", "2026-09-23"] });
    expect(items.map((i) => [i.dayKey, i.time, i.done, i.overdue, i.editable])).toEqual([
      ["2026-09-22", "08:00", true, false, true],
      ["2026-09-22", "18:00", false, true, true],
      ["2026-09-23", "08:00", false, false, true],
      ["2026-09-23", "18:00", false, false, true],
    ]);
    expect(items[0].recordId).toBe("r1");
    expect(items[0].key).toBe("s1:2026-09-22:08:00");
    expect(items[0].scheduleId).toBe("s1");
    expect(items[0].recordType).toBe("medication");
    expect(items[0].title).toBe("藥");
  });

  it("done state ignores the record type (schedule type changed later)", () => {
    const items = buildTodos({ ...base, schedules: [sched("s1", "p1")], records: [rec("r1", "s1:2026-09-23:08:00", "weight")], days: ["2026-09-23"] });
    expect(items[0].done).toBe(true);
  });

  it("drops schedules whose pet is not in the list (archived) and orders pets by list order", () => {
    const items = buildTodos({ ...base, pets: [pet("p2"), pet("p1")], schedules: [sched("s1", "p1"), sched("s2", "p2"), sched("s3", "gone")], days: ["2026-09-23"] });
    expect(items.map((i) => `${i.petId}:${i.time}`)).toEqual(["p2:08:00", "p1:08:00", "p2:18:00", "p1:18:00"]);
  });

  it("future days are read-only previews", () => {
    const items = buildTodos({ ...base, schedules: [sched("s1", "p1")], days: ["2026-09-24"] });
    expect(items.every((i) => !i.editable && !i.overdue)).toBe(true);
  });

  it("adds anniversary rows on the day only, ahead of schedule rows", () => {
    const p = pet("p1", { birthday: "2024-09-23", homecomingDate: "2025-09-22", anniversaries: [{ id: "a1", name: "結紮日", icon: "Cake", date: "2026-09-23", remind: true }, { id: "a2", name: "靜音", icon: "Cake", date: "2026-09-23", remind: false }] });
    const items = buildTodos({ ...base, pets: [p], schedules: [sched("s1", "p1")], days: ["2026-09-22", "2026-09-23"] });
    const titles = items.filter((i) => i.kind === "anniversary").map((i) => [i.dayKey, i.title]);
    expect(titles).toEqual([
      ["2026-09-22", "小黑 到家 1 週年"],
      ["2026-09-23", "小黑 2 歲生日"],
      ["2026-09-23", "小黑:結紮日"],
    ]);
    const today = items.filter((i) => i.dayKey === "2026-09-23");
    expect(today.map((i) => i.kind)).toEqual(["anniversary", "anniversary", "schedule", "schedule"]);
    expect(today[0].editable).toBe(false);
    expect(today[0].overdue).toBe(false);
  });

  it("adds a backup row when a backup is due, only on today", () => {
    const due = buildTodos({ ...base, schedules: [], lastBackupAt: null, days: ["2026-09-22", "2026-09-23"] });
    expect(due.map((i) => [i.kind, i.dayKey, i.petId, i.tone])).toEqual([["backup", "2026-09-23", null, "warn"]]);
    expect(due[0].title).toContain("還沒有備份過");
    const danger = buildTodos({ ...base, schedules: [], lastBackupAt: "2026-05-01T00:00:00.000Z", days: ["2026-09-23"] });
    expect(danger[0].tone).toBe("danger");
    expect(buildTodos({ ...base, schedules: [], days: ["2026-09-23"] })).toEqual([]);
    expect(buildTodos({ ...base, schedules: [], lastBackupAt: null, days: ["2026-09-22"] })).toEqual([]);
  });
});

describe("dueScheduleCount / nextDueAt", () => {
  // s1: 09-22 08:00 and 18:00 (past day, unticked); 09-23 08:00 (ticked); 09-23 18:00 (unticked)
  const items = buildTodos({ ...base, schedules: [sched("s1", "p1")], records: [rec("r1", "s1:2026-09-23:08:00")], days: ["2026-09-22", "2026-09-23"] });

  it("counts unticked schedule rows whose time has come: past days, and today up to now", () => {
    expect(dueScheduleCount(items, new Date(2026, 8, 23, 7, 59))).toBe(2);
    expect(dueScheduleCount(items, new Date(2026, 8, 23, 17, 59, 59))).toBe(2);
    expect(dueScheduleCount(items, new Date(2026, 8, 23, 18, 0))).toBe(3);
    expect(dueScheduleCount(items, new Date(2026, 8, 24, 0, 0))).toBe(3);
  });

  it("ignores anniversary and backup rows", () => {
    const rows = buildTodos({ ...base, pets: [pet("p1", { birthday: "2020-09-23" })], schedules: [], lastBackupAt: null, days: ["2026-09-23"] });
    expect(rows.map((i) => i.kind)).toEqual(["anniversary", "backup"]);
    expect(dueScheduleCount(rows, new Date(2026, 8, 23, 23, 59))).toBe(0);
    expect(nextDueAt(rows, new Date(2026, 8, 23, 0, 0))).toBeNull();
  });

  it("nextDueAt is the next unticked schedule time after now, null once the last one has passed", () => {
    expect(nextDueAt(items, new Date(2026, 8, 22, 12, 0))).toEqual(new Date(2026, 8, 22, 18, 0));
    expect(nextDueAt(items, new Date(2026, 8, 23, 7, 59))).toEqual(new Date(2026, 8, 23, 18, 0)); // 08:00 is ticked
    expect(nextDueAt(items, new Date(2026, 8, 23, 17, 59, 59))).toEqual(new Date(2026, 8, 23, 18, 0));
    expect(nextDueAt(items, new Date(2026, 8, 23, 18, 0))).toBeNull();
  });
});
