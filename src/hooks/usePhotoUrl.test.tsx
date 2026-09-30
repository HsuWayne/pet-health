import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { photoRepo } from "@/data/repos/photoRepo";
import { usePhotoUrl } from "@/hooks/usePhotoUrl";
import { photoDownloader } from "@/sync/photoDownloader";

function Probe({ id }: { id?: string }) {
  const url = usePhotoUrl(id);
  return <span data-testid="url">{url ?? "none"}</span>;
}

describe("usePhotoUrl", () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:mock"), revokeObjectURL: vi.fn() }));
    await db.photos.clear();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("asks the downloader exactly once for a photo that is not local", async () => {
    const ensure = vi.spyOn(photoDownloader, "ensure").mockImplementation(() => {});
    await act(async () => root.render(<Probe id="missing" />));
    await vi.waitFor(() => expect(ensure).toHaveBeenCalledWith("missing"));
    await new Promise((r) => setTimeout(r, 20));
    expect(ensure).toHaveBeenCalledTimes(1);
    expect(host.textContent).toBe("none");
  });

  it("does not ask for a photo that is local, and renders its object URL", async () => {
    const ensure = vi.spyOn(photoDownloader, "ensure").mockImplementation(() => {});
    await photoRepo.putRemote({ id: "have", width: 1, height: 1, byteSize: 1, createdAt: "2026-09-30T00:00:00.000Z" }, new Uint8Array([1]).buffer);
    await act(async () => root.render(<Probe id="have" />));
    await vi.waitFor(() => expect(host.textContent).toBe("blob:mock"));
    expect(ensure).not.toHaveBeenCalled();
  });

  it("does nothing without an id", async () => {
    const ensure = vi.spyOn(photoDownloader, "ensure").mockImplementation(() => {});
    await act(async () => root.render(<Probe />));
    await new Promise((r) => setTimeout(r, 20));
    expect(ensure).not.toHaveBeenCalled();
    expect(host.textContent).toBe("none");
  });
});
