import { afterEach, describe, expect, it, vi } from "vitest";
import { setAppBadge } from "@/platform/badge";

describe("setAppBadge", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sets the badge for a positive count and clears it at zero", async () => {
    const set = vi.fn(async () => undefined);
    const clear = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { setAppBadge: set, clearAppBadge: clear });
    await setAppBadge(3);
    expect(set).toHaveBeenCalledWith(3);
    await setAppBadge(0);
    expect(clear).toHaveBeenCalled();
  });

  it("is a no-op without the API and swallows rejections", async () => {
    vi.stubGlobal("navigator", {});
    await expect(setAppBadge(1)).resolves.toBeUndefined();
    vi.stubGlobal("navigator", {
      setAppBadge: async () => {
        throw new Error("not installed");
      },
    });
    await expect(setAppBadge(1)).resolves.toBeUndefined();
  });
});
