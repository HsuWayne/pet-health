import { describe, expect, it } from "vitest";
import { describeSync } from "./statusText";

describe("describeSync", () => {
  it("prefers the transient phases, then pending, then the last sync time", () => {
    expect(describeSync({ phase: "syncing", pendingCount: 3, pendingPhotos: 0 })).toBe("同步中…");
    expect(describeSync({ phase: "offline", pendingCount: 3, pendingPhotos: 0 })).toBe("離線");
    expect(describeSync({ phase: "error", pendingCount: 0, pendingPhotos: 0 })).toBe("同步失敗");
    expect(describeSync({ phase: "idle", pendingCount: 3, pendingPhotos: 0 })).toBe("待上傳 3 筆");
    expect(describeSync({ phase: "idle", pendingCount: 0, pendingPhotos: 0, lastSyncedAt: "2026-09-24T01:05:00.000Z" })).toMatch(/^已同步 \d{2}:\d{2}$/);
    expect(describeSync({ phase: "idle", pendingCount: 0, pendingPhotos: 0 })).toBe("尚未同步");
  });

  it("a household change wins over everything else", () => {
    expect(describeSync({ phase: "householdChanged", pendingCount: 3, pendingPhotos: 0, lastSyncedAt: "2026-09-24T01:05:00.000Z" })).toBe("家庭已變更,請到帳號頁處理");
  });
});
