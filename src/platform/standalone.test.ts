import { afterEach, describe, expect, it, vi } from "vitest";
import { isIos, isStandalone } from "@/platform/standalone";

describe("standalone detection", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is standalone when display-mode media query matches", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("standalone") }));
    expect(isStandalone()).toBe(true);
  });

  it("is not standalone in a normal tab", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    expect(isStandalone()).toBe(false);
  });

  it("detects iPhone user agent", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)", maxTouchPoints: 5, platform: "iPhone" });
    expect(isIos()).toBe(true);
  });

  it("does not flag Windows", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", maxTouchPoints: 0, platform: "Win32" });
    expect(isIos()).toBe(false);
  });
});
