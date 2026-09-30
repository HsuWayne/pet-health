import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { photoRepo } from "@/data/repos/photoRepo";
import { accountStore, type AccountState } from "@/sync/account";
import { photoDownloader } from "@/sync/photoDownloader";

const READY: AccountState = { status: "ready", user: { id: "u", email: "u@example.com", displayName: "U" }, household: { id: "h", name: "H", joinedAt: "2026-09-01T00:00:00.000Z", icsToken: "t" } };

function jpeg(width = 4, height = 3) {
  return new Response(new Uint8Array([1, 2, 3]), {
    status: 200,
    headers: { "content-type": "image/jpeg", "x-photo-width": String(width), "x-photo-height": String(height), "x-photo-created-at": "2026-09-30T00:00:00.000Z" },
  });
}
function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
/** Resolves once fetch has been called n times in total. */
function calledTimes(mock: { mock: { calls: unknown[] } }, n: number) {
  return vi.waitFor(() => expect(mock.mock.calls).toHaveLength(n));
}

describe("photoDownloader", () => {
  beforeEach(async () => {
    await db.photos.clear();
    photoDownloader.resetForTests();
    vi.spyOn(accountStore, "get").mockReturnValue(READY);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("downloads a missing photo into the local table with its metadata", async () => {
    const fetchMock = vi.fn(async () => jpeg(40, 30));
    vi.stubGlobal("fetch", fetchMock);
    photoDownloader.ensure("p1");
    await vi.waitFor(async () => expect(await photoRepo.get("p1")).toBeDefined());
    expect(fetchMock).toHaveBeenCalledWith("/api/photos/p1", expect.objectContaining({ method: "GET" }));
    const p = await photoRepo.get("p1");
    expect(p).toMatchObject({ width: 40, height: 30, byteSize: 3, createdAt: "2026-09-30T00:00:00.000Z", dirty: 0 });
  });

  it("does nothing when signed out or without a household", async () => {
    const fetchMock = vi.fn(async () => jpeg());
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(accountStore, "get").mockReturnValue({ status: "signedOut" });
    photoDownloader.ensure("p1");
    vi.spyOn(accountStore, "get").mockReturnValue({ status: "noHousehold", user: READY.user });
    photoDownloader.ensure("p1");
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("skips a photo that is already local", async () => {
    const fetchMock = vi.fn(async () => jpeg());
    vi.stubGlobal("fetch", fetchMock);
    await photoRepo.putRemote({ id: "have", width: 1, height: 1, byteSize: 1, createdAt: "2026-09-30T00:00:00.000Z" }, new Uint8Array([1]).buffer);
    photoDownloader.ensure("have");
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requests each id once while in flight and at most four at a time", async () => {
    const release: (() => void)[] = [];
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => release.push(() => resolve(jpeg()))));
    vi.stubGlobal("fetch", fetchMock);
    for (const id of ["a", "b", "c", "d", "e", "f"]) photoDownloader.ensure(id);
    photoDownloader.ensure("a");
    await calledTimes(fetchMock, 4);
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).toHaveBeenCalledTimes(4);
    release[0]();
    await calledTimes(fetchMock, 5);
    release.slice(1).forEach((r) => r());
    await calledTimes(fetchMock, 6);
    release[5]();
    await vi.waitFor(async () => expect(await db.photos.count()).toBe(6));
  });

  it("remembers a failure for a minute, and reset() forgets it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const fetchMock = vi.fn(async () => json({ error: "not_found" }, 404));
    vi.stubGlobal("fetch", fetchMock);
    photoDownloader.ensure("missing");
    await calledTimes(fetchMock, 1);
    await new Promise((r) => setTimeout(r, 20)); // let the failure settle
    photoDownloader.ensure("missing");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 61_000);
    photoDownloader.ensure("missing");
    await calledTimes(fetchMock, 2);
    await new Promise((r) => setTimeout(r, 20));
    photoDownloader.reset();
    photoDownloader.ensure("missing");
    await calledTimes(fetchMock, 3);
  });

  it("reset() alone re-fetches a failed id, not one that succeeded", async () => {
    const fetchMock = vi.fn(async (url: string) => (url.endsWith("/bad") ? json({ error: "not_ready" }, 404) : jpeg()));
    vi.stubGlobal("fetch", fetchMock);
    photoDownloader.ensure("bad");
    photoDownloader.ensure("good");
    await calledTimes(fetchMock, 2);
    await vi.waitFor(async () => expect(await photoRepo.get("good")).toBeDefined());
    await new Promise((r) => setTimeout(r, 20)); // let the failure settle
    photoDownloader.reset();
    await calledTimes(fetchMock, 3);
    expect(fetchMock.mock.calls[2][0]).toBe("/api/photos/bad");
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("a network failure is also remembered, not thrown", async () => {
    const fetchMock = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", fetchMock);
    photoDownloader.ensure("offline");
    await calledTimes(fetchMock, 1);
    await new Promise((r) => setTimeout(r, 20));
    photoDownloader.ensure("offline");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
