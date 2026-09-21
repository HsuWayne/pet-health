import { describe, expect, it, vi } from "vitest";
import { PHOTO_LIMITS, compressToJpeg } from "@/platform/imageCompress";

describe("compressToJpeg", () => {
  it("passes the size limits to the compressor and returns dimensions", async () => {
    const input = new File([new Uint8Array(10)], "a.heic", { type: "image/heic" });
    const out = new Blob([new Uint8Array(4)], { type: "image/jpeg" });
    const compress = vi.fn(async () => out);
    const measure = vi.fn(async () => ({ width: 1600, height: 1200 }));

    const result = await compressToJpeg(input, { compress, measure });

    expect(compress).toHaveBeenCalledWith(input, { maxSizeMB: 0.3, maxWidthOrHeight: 1600, fileType: "image/jpeg", useWebWorker: true });
    expect(measure).toHaveBeenCalledWith(out);
    expect(result).toEqual({ blob: out, width: 1600, height: 1200 });
    expect(PHOTO_LIMITS.maxSizeMB).toBe(0.3);
  });

  it("rejects when the compressor fails", async () => {
    const input = new File([new Uint8Array(10)], "a.jpg", { type: "image/jpeg" });
    await expect(compressToJpeg(input, { compress: async () => { throw new Error("boom"); }, measure: async () => ({ width: 1, height: 1 }) })).rejects.toThrow("boom");
  });
});
