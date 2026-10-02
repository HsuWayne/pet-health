import { beforeEach, describe, expect, it, vi } from "vitest";
import { nodeToPngFile } from "@/platform/exportImage";

const toBlob = vi.fn();
vi.mock("html-to-image", () => ({ toBlob: (...args: unknown[]) => toBlob(...args) }));

describe("nodeToPngFile", () => {
  beforeEach(() => toBlob.mockReset());

  it("renders the node at the given pixel ratio and wraps the PNG in a named file", async () => {
    toBlob.mockResolvedValue(new Blob(["png"], { type: "image/png" }));
    const node = document.createElement("div");
    const file = await nodeToPngFile(node, "小黑-報告.png", 1.5);
    expect(toBlob).toHaveBeenCalledWith(node, { pixelRatio: 1.5 });
    expect(file.name).toBe("小黑-報告.png");
    expect(file.type).toBe("image/png");
    expect(file.size).toBe(3);
  });

  it("writes the computed color and font of SVG children inline, because the library copies an <svg> without its styles", async () => {
    toBlob.mockResolvedValue(new Blob(["png"], { type: "image/png" }));
    const sheet = document.createElement("style");
    sheet.textContent = ".chart-tick { color: rgb(1, 2, 3); font-size: 10px; font-weight: 600; }";
    const node = document.createElement("div");
    node.innerHTML = '<svg><g><text class="chart-tick">12.5</text></g></svg><p class="chart-tick">outside</p>';
    document.head.appendChild(sheet);
    document.body.appendChild(node);
    try {
      await nodeToPngFile(node, "a.png", 2);
      const text = node.querySelector("text") as SVGTextElement;
      expect(text.style.color).toBe("rgb(1, 2, 3)");
      expect(text.style.fontSize).toBe("10px");
      expect(text.style.fontWeight).toBe("600");
      expect((node.querySelector("p") as HTMLElement).style.color).toBe("");
    } finally {
      node.remove();
      sheet.remove();
    }
  });

  it("fails when the library produces no image", async () => {
    toBlob.mockResolvedValue(null);
    await expect(nodeToPngFile(document.createElement("div"), "a.png", 2)).rejects.toThrow("image export produced no data");
  });
});
