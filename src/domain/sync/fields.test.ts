import { describe, expect, it } from "vitest";
import { stripSyncFields } from "./fields";

describe("stripSyncFields", () => {
  it("removes dirty and rev and keeps everything else", () => {
    expect(stripSyncFields({ id: "a", dirty: 1, rev: 3, name: "x" })).toEqual({ id: "a", name: "x" });
    expect(stripSyncFields({ id: "b", dirty: 0 })).toEqual({ id: "b" });
  });
});
