import { afterEach, describe, expect, it, vi } from "vitest";
import { canShareFiles, shareOrDownload } from "@/platform/share";

const file = new File([new Uint8Array([1])], "x.zip", { type: "application/zip" });

describe("shareOrDownload", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shares when the browser can share files", async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share, canShare: () => true });
    expect(canShareFiles()).toBe(true);
    expect(await shareOrDownload(file)).toBe("shared");
    expect(share).toHaveBeenCalledWith({ files: [file], title: "x.zip" });
  });

  it("reports cancellation", async () => {
    vi.stubGlobal("navigator", { share: async () => { throw new DOMException("cancel", "AbortError"); }, canShare: () => true });
    expect(await shareOrDownload(file)).toBe("cancelled");
  });

  it("falls back to a download link when share exists but refuses (desktop Chrome NotAllowedError)", async () => {
    vi.stubGlobal("navigator", { share: async () => { throw new DOMException("no gesture", "NotAllowedError"); }, canShare: () => true });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined });
    expect(await shareOrDownload(file)).toBe("downloaded");
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });

  it("falls back to a download link without share support", async () => {
    vi.stubGlobal("navigator", {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined });
    expect(canShareFiles()).toBe(false);
    expect(await shareOrDownload(file)).toBe("downloaded");
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });
});
