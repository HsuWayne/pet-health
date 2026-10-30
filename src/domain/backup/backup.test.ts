import { strFromU8, unzipSync, zipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { backupFileName, packBackup } from "@/domain/backup/pack";
import { type BackupData, scheduleRuleSchema } from "@/domain/backup/schema";
import { unpackBackup } from "@/domain/backup/unpack";

const now = "2026-09-17T01:02:03.000Z";
const data: BackupData = {
  pets: [
    { id: "p1", name: "小黑", species: "dog", sex: "male", photoFocus: { x: 0.4, y: 0.6, scale: 1.5 }, chipHistory: [], anniversaries: [], createdAt: now, updatedAt: now },
  ],
  records: [
    { id: "r1", petId: "p1", type: "water", occurredAt: now, photoIds: ["ph1"], payload: { amountMl: 100 }, source: "manual", createdAt: now, updatedAt: now },
    { id: "r2", petId: "p1", type: "future_type", occurredAt: now, photoIds: [], payload: { x: 1 }, source: "manual", createdAt: now, updatedAt: now },
  ],
  photos: [{ id: "ph1", width: 10, height: 10, byteSize: 3, createdAt: now }],
  settings: [{ key: "currentPetId", value: "p1" }],
  schedules: [],
  inventory: [],
  toys: [],
};
const photos = new Map([["ph1", new Uint8Array([1, 2, 3])]]);
const schemas = { water: z.object({ amountMl: z.int().min(1) }) };

describe("backup pack/unpack", () => {
  it("names the file by export day", () => {
    expect(backupFileName(new Date(2026, 8, 17, 9).toISOString())).toBe("pet-health-backup-2026-09-17.zip");
  });

  it("packs manifest, data and photos and unpacks them back", () => {
    const zip = packBackup(data, photos, now, 2);
    const files = unzipSync(zip);
    expect(Object.keys(files).sort()).toEqual(["data.json", "manifest.json", "photos/ph1.jpg"]);
    const manifest = JSON.parse(strFromU8(files["manifest.json"]));
    expect(manifest).toEqual({ app: "pet-health", schemaVersion: 2, exportedAt: now, counts: { pets: 1, records: 2, photos: 1, schedules: 0, inventory: 0, toys: 0 } });

    const result = unpackBackup(zip, schemas, 2);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bundle.data).toEqual(data);
      expect([...result.bundle.photos.get("ph1")!]).toEqual([1, 2, 3]);
      expect(result.bundle.manifest.counts.records).toBe(2);
    }
  });

  it("rejects non-zip input and missing entries", () => {
    const bad = unpackBackup(new Uint8Array([1, 2, 3, 4]), schemas, 2);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors[0]).toContain("不是有效的備份檔");

    const noData = unpackBackup(zipSync({ "manifest.json": strToU8("{}") }), schemas, 2);
    expect(noData.ok).toBe(false);
    if (!noData.ok) expect(noData.errors.join("\n")).toContain("data.json");
  });

  it("reports payload, reference and photo errors with locations", () => {
    const broken: BackupData = {
      ...data,
      records: [
        { ...data.records[0], payload: { amountMl: 0 } },
        { ...data.records[1], id: "r3", petId: "nope" },
      ],
    };
    const zip = packBackup(broken, new Map(), now, 2);
    const result = unpackBackup(zip, schemas, 2);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((e) => e.startsWith("records[0]") && e.includes("water"))).toBe(true);
      expect(result.errors.some((e) => e.startsWith("records[1]") && e.includes("nope"))).toBe(true);
      expect(result.errors.some((e) => e.includes("photos/ph1.jpg"))).toBe(true);
    }
  });

  it("rejects duplicate ids", () => {
    const broken: BackupData = {
      ...data,
      pets: [data.pets[0], { ...data.pets[0] }],
      records: [{ ...data.records[0], photoIds: ["missing"] }],
    };
    const zip = packBackup(broken, photos, now, 2);
    const result = unpackBackup(zip, schemas, 2);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toContain("pets: id p1 重複");
  });

  it("a record photo that is not in the backup is a warning, not an error", () => {
    const partial: BackupData = { ...data, records: [{ ...data.records[0], photoIds: ["ph1", "missing", "missing2"] }, data.records[1]] };
    const result = unpackBackup(packBackup(partial, photos, now, 2), schemas, 2);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.warnings).toEqual(["有 2 張照片不在備份檔裡(拍照的裝置尚未上傳,或這台裝置還沒下載);還原後登入同步會自動取回。"]);
      expect(result.bundle.data.records[0].photoIds).toEqual(["ph1", "missing", "missing2"]);
    }
    const complete = unpackBackup(packBackup(data, photos, now, 2), schemas, 2);
    expect(complete.ok).toBe(true);
    if (complete.ok) expect(complete.warnings).toEqual([]);
  });

  it("a photo listed in data.photos but missing its file is still an error", () => {
    const result = unpackBackup(packBackup(data, new Map(), now, 2), schemas, 2);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toEqual(["缺少照片檔 photos/ph1.jpg"]);
  });

  it("ignores photo references on soft-deleted records", () => {
    const withDeleted: BackupData = { ...data, records: [{ ...data.records[0], photoIds: ["gone"], deletedAt: now }] };
    const result = unpackBackup(packBackup(withDeleted, photos, now, 2), schemas, 2);
    expect(result.ok).toBe(true);
  });

  it("rejects malformed day strings in pet fields", () => {
    const badPet: BackupData = { ...data, pets: [{ ...data.pets[0], anniversaries: [{ id: "a1", name: "x", icon: "Cake", date: "2026/01/01", remind: true }] }] };
    const result = unpackBackup(packBackup(badPet, photos, now, 2), schemas, 2);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join("\n")).toContain("pets[0].anniversaries[0].date");
  });

  it("rejects a manifest from another app or bad schema rows", () => {
    const zip = zipSync({
      "manifest.json": strToU8(JSON.stringify({ app: "other", schemaVersion: 1, exportedAt: now, counts: { pets: 0, records: 0, photos: 0 } })),
      "data.json": strToU8(JSON.stringify({ pets: [{ id: "p" }], records: [], photos: [], settings: [] })),
    });
    const result = unpackBackup(zip, schemas, 2);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((e) => e.startsWith("manifest"))).toBe(true);
      expect(result.errors.some((e) => e.startsWith("data"))).toBe(true);
    }
  });

  it("rejects a photoFocus outside its range", () => {
    const bad: BackupData = { ...data, pets: [{ ...data.pets[0], photoFocus: { x: 0.5, y: 0.5, scale: 9 } }] };
    const result = unpackBackup(packBackup(bad, photos, now, 2), schemas, 2);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some((e) => e.includes("pets[0]"))).toBe(true);
  });

  it("refuses a backup written by a newer schema version", () => {
    const zip = packBackup(data, photos, now, 99);
    const result = unpackBackup(zip, schemas, 2);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toEqual(["備份來自較新版本的 App(schema 99),請先更新 App 再還原。"]);
    expect(unpackBackup(packBackup(data, photos, now, 2), schemas, 2).ok).toBe(true);
  });

  it("treats an Object.prototype member name as an unknown record type", () => {
    const hostile: BackupData = { ...data, records: [{ ...data.records[1], type: "constructor" }] };
    const result = unpackBackup(packBackup(hostile, photos, now, 2), schemas, 2);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.bundle.data.records[0].type).toBe("constructor");
  });

  it("accepts a v3 backup without schedules and round-trips a v4 one", () => {
    const v3 = { pets: data.pets, records: data.records, photos: data.photos, settings: data.settings };
    const zipV3 = zipSync({
      "manifest.json": strToU8(JSON.stringify({ app: "pet-health", schemaVersion: 3, exportedAt: now, counts: { pets: 1, records: 2, photos: 1 } })),
      "data.json": strToU8(JSON.stringify(v3)),
      "photos/ph1.jpg": [new Uint8Array([1, 2, 3]), { level: 0 }],
    });
    const old = unpackBackup(zipV3, schemas, 4);
    expect(old.ok).toBe(true);
    if (old.ok) {
      expect(old.bundle.data.schedules).toEqual([]);
      expect(old.bundle.data.inventory).toEqual([]);
    }

    const schedule = {
      id: "s1", petId: "p1", recordType: "medication", title: "藥", rule: { kind: "weekly" as const, weekdays: [1, 4], time: "20:00" },
      alertMinutesBefore: 10, payloadTemplate: { name: "x" }, active: true, startDate: "2026-09-01", endDate: "2026-12-31", createdAt: now, updatedAt: now,
    };
    const v4: BackupData = { ...data, schedules: [schedule] };
    const result = unpackBackup(packBackup(v4, photos, now, 4), schemas, 4);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bundle.data.schedules).toEqual([schedule]);
      expect(result.bundle.manifest.counts.schedules).toBe(1);
    }
  });

  it("rejects a schedule with a bad rule or an unknown pet", () => {
    const bad: BackupData = {
      ...data,
      schedules: [
        { id: "s1", petId: "nope", recordType: "medication", title: "藥", rule: { kind: "daily", times: ["8:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01", createdAt: now, updatedAt: now },
      ],
    };
    const result = unpackBackup(packBackup(bad, photos, now, 4), schemas, 4);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join("\n")).toContain("data.schedules[0].rule");
    }
    const unknownPet: BackupData = { ...bad, schedules: [{ ...bad.schedules[0], rule: { kind: "daily", times: ["08:00"] } }] };
    const r2 = unpackBackup(packBackup(unknownPet, photos, now, 4), schemas, 4);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.errors).toContain("schedules[0] (藥): 找不到寵物 nope");
  });

  it("round-trips inventory and rejects a link to a schedule that is not in the backup", () => {
    const schedule = { id: "s1", petId: "p1", recordType: "feeding", title: "早餐", rule: { kind: "daily" as const, times: ["08:00"] }, alertMinutesBefore: 0, active: true, startDate: "2026-09-01", createdAt: now, updatedAt: now };
    const item = { id: "i1", name: "飼料", unit: "g" as const, packageSize: 2000, links: [{ scheduleId: "s1", qtyPerEvent: 50 }], stockQty: 100, stockAt: "2026-10-01", leadDays: 3, expenseCategory: "food" as const, lastPurchasedAt: "2026-09-30", createdAt: now, updatedAt: now };
    const good: BackupData = { ...data, schedules: [schedule], inventory: [item] };
    const result = unpackBackup(packBackup(good, photos, now, 7), schemas, 7);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bundle.data.inventory).toEqual([item]);
      expect(result.bundle.manifest.counts.inventory).toBe(1);
    }

    const dangling: BackupData = { ...good, inventory: [{ ...item, links: [{ scheduleId: "nope", qtyPerEvent: 50 }] }] };
    const r2 = unpackBackup(packBackup(dangling, photos, now, 7), schemas, 7);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.errors).toContain("inventory[0] (飼料): 找不到排程 nope");

    const twice: BackupData = { ...good, inventory: [{ ...item, links: [{ scheduleId: "s1", qtyPerEvent: 50 }, { scheduleId: "s1", qtyPerEvent: 10 }] }] };
    const r3 = unpackBackup(packBackup(twice, photos, now, 7), schemas, 7);
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.errors.join("\n")).toContain("data.inventory[0].links");

    const longName: BackupData = { ...good, inventory: [{ ...item, name: "a".repeat(41) }] };
    expect(unpackBackup(packBackup(longName, photos, now, 7), schemas, 7).ok).toBe(false);
  });

  it("round-trips toys, accepts a shared toy and rejects a toy of a pet that is not in the backup", () => {
    const toy = { id: "t1", name: "繩結球", category: "rope" as const, petId: "p1", favorite: true, cleaningIntervalDays: 7, cleanings: ["2026-10-20", "2026-10-10"], createdAt: now, updatedAt: now };
    const good: BackupData = { ...data, toys: [toy, { ...toy, id: "t2", petId: null, cleaningIntervalDays: undefined }] };
    const result = unpackBackup(packBackup(good, photos, now, 8), schemas, 8);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bundle.data.toys).toEqual(good.toys);
      expect(result.bundle.manifest.counts.toys).toBe(2);
    }
    const orphan: BackupData = { ...good, toys: [{ ...toy, petId: "nope" }] };
    const r2 = unpackBackup(packBackup(orphan, photos, now, 8), schemas, 8);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.errors).toContain("toys[0] (繩結球): 找不到寵物 nope");
    const dup: BackupData = { ...good, toys: [{ ...toy, cleanings: ["2026-10-20", "2026-10-20"] }] };
    expect(unpackBackup(packBackup(dup, photos, now, 8), schemas, 8).ok).toBe(false);
  });
});

describe("scheduleRuleSchema", () => {
  it("accepts everyMonths 2 to 24 on a monthly rule and keeps it", () => {
    const rule = { kind: "monthly", dayOfMonth: 15, time: "09:00", everyMonths: 3 };
    expect(scheduleRuleSchema.parse(rule)).toEqual(rule);
    expect(scheduleRuleSchema.safeParse({ kind: "monthly", dayOfMonth: 15, time: "09:00" }).success).toBe(true);
    expect(scheduleRuleSchema.safeParse({ ...rule, everyMonths: 1 }).success).toBe(false);
    expect(scheduleRuleSchema.safeParse({ ...rule, everyMonths: 25 }).success).toBe(false);
  });
});
