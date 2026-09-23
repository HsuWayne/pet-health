import { describe, expect, it } from "vitest";
import { ruleText } from "@/domain/schedule/ruleText";

describe("ruleText", () => {
  it("describes every rule kind in Chinese", () => {
    expect(ruleText({ kind: "daily", times: ["18:00", "08:00"] })).toBe("每天 08:00、18:00");
    expect(ruleText({ kind: "weekly", weekdays: [4, 1], time: "20:00" })).toBe("每週一、四 20:00");
    expect(ruleText({ kind: "monthly", dayOfMonth: 15, time: "09:00" })).toBe("每月 15 日 09:00");
    expect(ruleText({ kind: "interval", everyDays: 30, time: "09:00" })).toBe("每 30 天 09:00");
    expect(ruleText({ kind: "once", date: "2026-10-03", time: "10:30" })).toBe("2026-10-03 10:30");
  });
});
