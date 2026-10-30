import { describe, expect, it } from "vitest";
import type { Toy } from "@/data/types";
import { MAX_CLEANINGS, cleaningStatus, cleaningText, lastCleanedText, markCleanedPatch, removeCleaningPatch } from "@/domain/toys/cleaning";

const toy = (extra: Partial<Toy> = {}): Toy => ({
  id: "t1", name: "繩結球", category: "rope", petId: "p1", favorite: false, cleaningIntervalDays: 7, cleanings: [], createdAt: "2026-10-20T01:00:00.000Z", updatedAt: "", dirty: 0, ...extra,
});

describe("cleaningStatus", () => {
  it("is null without an interval or when archived", () => {
    expect(cleaningStatus(toy({ cleaningIntervalDays: undefined }), "2026-10-30")).toBeNull();
    expect(cleaningStatus(toy({ archivedAt: "2026-10-29T00:00:00.000Z" }), "2026-10-30")).toBeNull();
  });

  it("a never-cleaned toy counts from its creation day", () => {
    expect(cleaningStatus(toy(), "2026-10-20")).toEqual({ lastCleaned: null, dueDay: "2026-10-27", daysUntilDue: 7, needsClean: false });
    expect(cleaningStatus(toy(), "2026-10-27")).toMatchObject({ daysUntilDue: 0, needsClean: true });
  });

  it("counts from the last cleaning: before, on and after the due day", () => {
    const t = toy({ cleanings: ["2026-10-20", "2026-10-10"] });
    expect(cleaningStatus(t, "2026-10-25")).toEqual({ lastCleaned: "2026-10-20", dueDay: "2026-10-27", daysUntilDue: 2, needsClean: false });
    expect(cleaningStatus(t, "2026-10-27")).toMatchObject({ daysUntilDue: 0, needsClean: true });
    expect(cleaningStatus(t, "2026-10-30")).toMatchObject({ daysUntilDue: -3, needsClean: true });
  });

  it("a future cleaning day stays first and the status stays finite", () => {
    const t = toy({ cleanings: ["2026-11-05", "2026-10-20"] });
    expect(cleaningStatus(t, "2026-10-30")).toEqual({ lastCleaned: "2026-11-05", dueDay: "2026-11-12", daysUntilDue: 13, needsClean: false });
    expect(markCleanedPatch(t, "2026-10-30").cleanings).toEqual(["2026-11-05", "2026-10-30", "2026-10-20"]);
  });
});

describe("markCleanedPatch / removeCleaningPatch", () => {
  it("prepends today once, keeps newest first and caps the list", () => {
    expect(markCleanedPatch(toy({ cleanings: ["2026-10-20"] }), "2026-10-30").cleanings).toEqual(["2026-10-30", "2026-10-20"]);
    expect(markCleanedPatch(toy({ cleanings: ["2026-10-30", "2026-10-20"] }), "2026-10-30").cleanings).toEqual(["2026-10-30", "2026-10-20"]);
    const many = Array.from({ length: MAX_CLEANINGS }, (_, i) => `2026-01-${String(i + 1).padStart(2, "0")}`).reverse();
    const patched = markCleanedPatch(toy({ cleanings: many }), "2026-10-30").cleanings;
    expect(patched).toHaveLength(MAX_CLEANINGS);
    expect(patched[0]).toBe("2026-10-30");
    expect(patched).not.toContain("2026-01-01");
  });

  it("removeCleaningPatch drops one day and leaves the rest", () => {
    expect(removeCleaningPatch(toy({ cleanings: ["2026-10-30", "2026-10-20"] }), "2026-10-30").cleanings).toEqual(["2026-10-20"]);
    expect(removeCleaningPatch(toy({ cleanings: ["2026-10-20"] }), "2026-10-30").cleanings).toEqual(["2026-10-20"]);
  });
});

describe("cleaningText / lastCleanedText", () => {
  it("describes the status", () => {
    expect(cleaningText(null)).toBe("不提醒");
    expect(cleaningText({ lastCleaned: null, dueDay: "2026-11-02", daysUntilDue: 3, needsClean: false })).toBe("3 天後要洗");
    expect(cleaningText({ lastCleaned: null, dueDay: "2026-10-30", daysUntilDue: 0, needsClean: true })).toBe("今天要洗");
    expect(cleaningText({ lastCleaned: null, dueDay: "2026-10-28", daysUntilDue: -2, needsClean: true })).toBe("已過 2 天沒洗");
    expect(lastCleanedText({ lastCleaned: "2026-10-05", dueDay: "2026-10-12", daysUntilDue: -18, needsClean: true })).toBe("上次 10/5");
    expect(lastCleanedText({ lastCleaned: null, dueDay: "2026-10-12", daysUntilDue: -18, needsClean: true })).toBe("還沒洗過");
  });
});
