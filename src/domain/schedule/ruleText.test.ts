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

  it("describes every-N-months and yearly rules", () => {
    expect(ruleText({ kind: "monthly", dayOfMonth: 15, time: "09:00", everyMonths: 3 })).toBe("每 3 個月 15 日 09:00");
    expect(ruleText({ kind: "monthly", dayOfMonth: 2, time: "09:00", everyMonths: 12 }, "2027-10-02")).toBe("每年 10 月 2 日 09:00");
    expect(ruleText({ kind: "monthly", dayOfMonth: 31, time: "09:00", everyMonths: 12 }, "2026-11-30")).toBe("每年 11 月 30 日 09:00");
    expect(ruleText({ kind: "monthly", dayOfMonth: 2, time: "09:00", everyMonths: 12 })).toBe("每 12 個月 2 日 09:00");
    expect(ruleText({ kind: "monthly", dayOfMonth: 15, time: "09:00" }, "2026-10-02")).toBe("每月 15 日 09:00");
  });
});
