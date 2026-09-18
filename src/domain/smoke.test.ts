import { describe, expect, it } from "vitest";

describe("test runner", () => {
  it("has indexedDB from fake-indexeddb", () => {
    expect(typeof indexedDB).toBe("object");
  });
});
