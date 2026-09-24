import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "@/platform/calendarOpen";

describe("copyText", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("writes to the clipboard when available", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    expect(await copyText("webcal://x")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("webcal://x");
  });

  it("returns false without a clipboard or when refused", async () => {
    vi.stubGlobal("navigator", {});
    expect(await copyText("x")).toBe(false);
    vi.stubGlobal("navigator", {
      clipboard: {
        writeText: async () => {
          throw new Error("denied");
        },
      },
    });
    expect(await copyText("x")).toBe(false);
  });
});
