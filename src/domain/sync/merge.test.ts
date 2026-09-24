import { describe, expect, it } from "vitest";
import { decideApply } from "./merge";

const t1 = "2026-09-24T10:00:00.000Z";
const t2 = "2026-09-24T11:00:00.000Z";

describe("decideApply", () => {
  it("inserts when there is no local row", () => {
    expect(decideApply(undefined, { updatedAt: t1 })).toBe("insert");
  });
  it("overwrites a clean local row whatever its timestamp", () => {
    expect(decideApply({ dirty: 0, updatedAt: t2 }, { updatedAt: t1 })).toBe("overwrite");
  });
  it("keeps a dirty local row only when it is newer", () => {
    expect(decideApply({ dirty: 1, updatedAt: t2 }, { updatedAt: t1 })).toBe("keepLocal");
    expect(decideApply({ dirty: 1, updatedAt: t1 }, { updatedAt: t2 })).toBe("overwrite");
    expect(decideApply({ dirty: 1, updatedAt: t1 }, { updatedAt: t1 })).toBe("overwrite");
  });
});
