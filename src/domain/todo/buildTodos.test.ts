import { describe, expect, it } from "vitest";
import type { InventoryItem, Pet, PetRecord, Schedule, Toy } from "@/data/types";
import { buildTodos, dueScheduleCount, expectedKeys, nextDueAt, todoWindow } from "@/domain/todo/buildTodos";

const pet = (id: string, extra: Partial<Pet> = {}): Pet => ({ id, name: id === "p1" ? "小黑" : "咪咪", species: "dog", sex: "unknown", chipHistory: [], anniversaries: [], createdAt: "", updatedAt: "", dirty: 0, ...extra });
const sched = (id: string, petId: string, extra: Partial<Schedule> = {}): Schedule => ({
  id, petId, recordType: "medication", title: "藥", rule: { kind: "daily", times: ["08:00", "18:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01", createdAt: "", updatedAt: "", dirty: 0, ...extra,
});
const rec = (id: string, occurrenceKey: string, type = "medication"): PetRecord => ({ id, petId: "p1", type, occurredAt: "2026-09-22T00:00:00.000Z", photoIds: [], payload: {}, source: "todo", occurrenceKey, createdAt: "", updatedAt: "", dirty: 0 });
const base = { pets: [pet("p1")], allPets: [pet("p1")], records: [] as PetRecord[], inventory: [] as InventoryItem[], toys: [] as Toy[], allSchedules: [] as Schedule[], today: "2026-09-23", lastBackupAt: "2026-09-20T00:00:00.000Z" };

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

const inv = (id: string, links: InventoryItem["links"], extra: Partial<InventoryItem> = {}): InventoryItem => ({
  id, name: "飼料", unit: "g", packageSize: 2000, links, stockQty: 0, stockAt: "2026-09-23", leadDays: 3, expenseCategory: "food", createdAt: "", updatedAt: "", dirty: 0, ...extra,
});

describe("buildTodos restock rows", () => {
  const s1 = sched("s1", "p1");

  it("appears on today only, after anniversaries and before schedule rows", () => {
    const p = pet("p1", { birthday: "2024-09-23" });
    const items = buildTodos({ ...base, pets: [p], allPets: [p], schedules: [s1], allSchedules: [s1], inventory: [inv("i1", [{ scheduleId: "s1", qtyPerEvent: 50 }])], days: ["2026-09-22", "2026-09-23"] });
    expect(items.filter((i) => i.dayKey === "2026-09-22").map((i) => i.kind)).toEqual(["schedule", "schedule"]);
    expect(items.filter((i) => i.dayKey === "2026-09-23").map((i) => i.kind)).toEqual(["anniversary", "restock", "schedule", "schedule"]);
    const row = items.find((i) => i.kind === "restock")!;
    expect(row).toMatchObject({ key: "restock:i1:2026-09-23", petId: "p1", title: "該買 飼料 了", subtitle: "已用完", inventoryId: "i1", done: false, overdue: false, editable: true });
    expect(row.time).toBeUndefined();
  });

  it("orders restock rows by days left", () => {
    const soon = inv("i1", [{ scheduleId: "s1", qtyPerEvent: 50 }], { stockQty: 100 }); // 1 day
    const now = inv("i2", [{ scheduleId: "s1", qtyPerEvent: 50 }], { stockQty: 0 }); // 0 days
    const items = buildTodos({ ...base, schedules: [s1], allSchedules: [s1], inventory: [soon, now], days: ["2026-09-23"] });
    expect(items.filter((i) => i.kind === "restock").map((i) => i.inventoryId)).toEqual(["i2", "i1"]);
  });

  it("a shared item has no pet, names both pets, and shows in a single-pet scope", () => {
    const pets = [pet("p1"), pet("p2")];
    const s2 = sched("s2", "p2");
    const shared = inv("i1", [{ scheduleId: "s1", qtyPerEvent: 100 }, { scheduleId: "s2", qtyPerEvent: 50 }]);
    const all = buildTodos({ ...base, pets, allPets: pets, schedules: [s1, s2], allSchedules: [s1, s2], inventory: [shared], days: ["2026-09-23"] });
    expect(all.filter((i) => i.kind === "restock")).toMatchObject([{ petId: null, title: "該買 飼料 了(小黑、咪咪共用)" }]);
    const onlyP2 = buildTodos({ ...base, pets: [pets[1]], allPets: pets, schedules: [s2], allSchedules: [s1, s2], inventory: [shared], days: ["2026-09-23"] });
    expect(onlyP2.filter((i) => i.kind === "restock")).toHaveLength(1);
  });

  it("skips an item whose pets are all out of scope", () => {
    const pets = [pet("p1"), pet("p2")];
    const items = buildTodos({ ...base, pets: [pets[1]], allPets: pets, schedules: [], allSchedules: [s1], inventory: [inv("i1", [{ scheduleId: "s1", qtyPerEvent: 50 }])], days: ["2026-09-23"] });
    expect(items.filter((i) => i.kind === "restock")).toHaveLength(0);
  });

  it("no row without a usable schedule, and a link to an archived pet's schedule does not count", () => {
    const inactive = buildTodos({ ...base, schedules: [], allSchedules: [{ ...s1, active: false }], inventory: [inv("i1", [{ scheduleId: "s1", qtyPerEvent: 50 }])], days: ["2026-09-23"] });
    expect(inactive.filter((i) => i.kind === "restock")).toHaveLength(0);
    const s2 = sched("s2", "p2"); // p2 is not in allPets: archived
    const archived = buildTodos({ ...base, schedules: [], allSchedules: [s2], inventory: [inv("i1", [{ scheduleId: "s2", qtyPerEvent: 50 }])], days: ["2026-09-23"] });
    expect(archived.filter((i) => i.kind === "restock")).toHaveLength(0);
  });

  it("dueScheduleCount ignores restock rows", () => {
    const items = buildTodos({ ...base, schedules: [], allSchedules: [s1], inventory: [inv("i1", [{ scheduleId: "s1", qtyPerEvent: 50 }])], days: ["2026-09-23"] });
    expect(items.filter((i) => i.kind === "restock")).toHaveLength(1);
    expect(dueScheduleCount(items, new Date(2026, 8, 23, 23))).toBe(0);
  });
});

const toy = (id: string, extra: Partial<Toy> = {}): Toy => ({
  id, name: "繩結球", category: "rope", petId: "p1", favorite: false, cleaningIntervalDays: 7, cleanings: ["2026-09-10"], createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "", dirty: 0, ...extra,
});

describe("buildTodos toy cleaning rows", () => {
  const s1 = sched("s1", "p1");

  it("appears on today only when due, after restock rows and before schedule rows", () => {
    const items = buildTodos({ ...base, schedules: [s1], allSchedules: [s1], inventory: [inv("i1", [{ scheduleId: "s1", qtyPerEvent: 50 }])], toys: [toy("t1")], days: ["2026-09-22", "2026-09-23"] });
    expect(items.filter((i) => i.dayKey === "2026-09-22").map((i) => i.kind)).toEqual(["schedule", "schedule"]);
    expect(items.filter((i) => i.dayKey === "2026-09-23").map((i) => i.kind)).toEqual(["restock", "toy_clean", "schedule", "schedule"]);
    const row = items.find((i) => i.kind === "toy_clean")!;
    expect(row).toMatchObject({ key: "toy:t1:2026-09-23", petId: "p1", title: "該洗 繩結球 了", subtitle: "上次 9/10", toyId: "t1", done: false, overdue: false, editable: true, tone: "warn" });
    expect(row.time).toBeUndefined();
    const notDue = buildTodos({ ...base, schedules: [], toys: [toy("t1", { cleanings: ["2026-09-20"] })], days: ["2026-09-23"] });
    expect(notDue.filter((i) => i.kind === "toy_clean")).toHaveLength(0);
  });

  it("skips archived toys, toys without an interval, and toys of a pet outside the scope", () => {
    const items = buildTodos({ ...base, schedules: [], toys: [toy("t1", { archivedAt: "2026-09-20T00:00:00.000Z" }), toy("t2", { cleaningIntervalDays: undefined }), toy("t3", { petId: "p2" })], days: ["2026-09-23"] });
    expect(items.filter((i) => i.kind === "toy_clean")).toHaveLength(0);
  });

  it("a toy of an archived pet is skipped", () => {
    const items = buildTodos({ ...base, schedules: [], toys: [toy("t1", { petId: "archived" })], days: ["2026-09-23"] });
    expect(items.filter((i) => i.kind === "toy_clean")).toHaveLength(0);
  });

  it("a shared toy shows in a single-pet scope with no pet, and overdue toys come first", () => {
    const shared = toy("t1", { petId: null, cleanings: ["2026-09-14"] }); // due 09-21: 2 days overdue
    const own = toy("t2", { cleanings: ["2026-09-01"] }); // due 09-08: 15 days overdue
    const onTime = toy("t3", { cleanings: ["2026-09-16"], name: "沒洗過" }); // due today
    const items = buildTodos({ ...base, schedules: [], toys: [shared, own, onTime], days: ["2026-09-23"] });
    expect(items.filter((i) => i.kind === "toy_clean").map((i) => [i.toyId, i.petId, i.tone])).toEqual([["t2", "p1", "warn"], ["t1", null, "warn"], ["t3", "p1", undefined]]);
    const never = buildTodos({ ...base, schedules: [], toys: [toy("t4", { cleanings: [], createdAt: "2026-09-10T00:00:00.000Z" })], days: ["2026-09-23"] });
    expect(never.find((i) => i.kind === "toy_clean")?.subtitle).toBe("還沒洗過");
  });
});
