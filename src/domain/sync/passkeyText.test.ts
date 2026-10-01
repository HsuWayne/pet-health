import { describe, expect, it } from "vitest";
import { passkeyMeta } from "@/domain/sync/passkeyText";

// Local noon, so the day is the same in whatever zone the test runs.
const at = (month: number, day: number) => new Date(2026, month - 1, day, 12).toISOString();

describe("passkeyMeta", () => {
  it("shows the registration day and that it has not been used", () => {
    expect(passkeyMeta({ id: "a", label: "iPhone", createdAt: at(10, 5) })).toBe("10/05 註冊 · 尚未使用");
  });

  it("shows the day it was last used", () => {
    expect(passkeyMeta({ id: "a", label: "iPhone", createdAt: at(10, 5), lastUsedAt: at(10, 12) })).toBe("10/05 註冊 · 上次使用 10/12");
  });
});
