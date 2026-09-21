import { describe, expect, it } from "vitest";
import { backupStatus } from "@/domain/backupStatus";

const today = new Date(2026, 8, 17);
const daysAgo = (n: number) => new Date(2026, 8, 17 - n, 12).toISOString();

describe("backupStatus", () => {
  it("is quiet with no data and no backup", () => {
    expect(backupStatus(null, false, today)).toEqual({ level: "ok", message: "" });
  });

  it("warns when there is data but never a backup", () => {
    expect(backupStatus(null, true, today).level).toBe("warn");
    expect(backupStatus(null, true, today).message).toContain("還沒有備份過");
  });

  it("is ok under 30 days, warns from 30, danger from 90", () => {
    expect(backupStatus(daysAgo(29), true, today).level).toBe("ok");
    expect(backupStatus(daysAgo(30), true, today)).toEqual({ level: "warn", message: "已 30 天沒有備份。" });
    expect(backupStatus(daysAgo(89), true, today).level).toBe("warn");
    expect(backupStatus(daysAgo(90), true, today)).toEqual({ level: "danger", message: "已 90 天沒有備份。" });
  });
});
