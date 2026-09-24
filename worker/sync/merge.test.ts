import { describe, expect, it } from "vitest";
import { decidePush } from "./merge";

const t1 = "2026-09-24T10:00:00.000Z";
const t2 = "2026-09-24T11:00:00.000Z";

describe("decidePush", () => {
  it("writes a row the server has never seen", () => {
    expect(decidePush(undefined, { id: "a", updatedAt: t1 }, undefined)).toBe("write");
  });
  it("writes when the client is newer, accepts when equal, replaces when the server is newer", () => {
    expect(decidePush({ updatedAt: t1 }, { id: "a", updatedAt: t2 }, undefined)).toBe("write");
    expect(decidePush({ updatedAt: t1 }, { id: "a", updatedAt: t1 }, undefined)).toBe("accepted");
    expect(decidePush({ updatedAt: t2 }, { id: "a", updatedAt: t1 }, undefined)).toBe("replaced");
  });
  it("dedupes when another id owns the unique key, even if the client is newer", () => {
    expect(decidePush(undefined, { id: "a", updatedAt: t2 }, "b")).toBe("deduped");
    expect(decidePush({ updatedAt: t1 }, { id: "a", updatedAt: t2 }, "a")).toBe("write");
  });
  it("treats an unparsable client timestamp as older (server wins)", () => {
    expect(decidePush({ updatedAt: t1 }, { id: "a", updatedAt: "garbage" }, undefined)).toBe("replaced");
  });
});
