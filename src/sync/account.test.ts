import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import type { AccountInfo } from "@/domain/sync/types";
import { accountStore } from "@/sync/account";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { toast } from "sonner";

vi.mock("@/platform/navigate", () => ({ assignLocation: vi.fn() }));
import { assignLocation } from "@/platform/navigate";

const info: AccountInfo = { user: { id: "u1", email: "a@x", displayName: "Amy" }, household: null };
const ready: AccountInfo = { ...info, household: { id: "h1", name: "家", joinedAt: "2026-09-24T00:00:00.000Z", icsToken: "tok" } };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("accountStore", () => {
  let cleanup: (() => void) | undefined;

  beforeEach(async () => {
    await db.settings.clear();
    accountStore.resetForTests();
    vi.mocked(toast.error).mockClear();
  });
  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    vi.unstubAllGlobals();
  });

  it("starts unknown, then reflects /api/me and caches it", async () => {
    expect(accountStore.get().status).toBe("unknown");
    vi.stubGlobal("fetch", vi.fn(async () => json(info)));
    await accountStore.refresh();
    expect(accountStore.get()).toEqual({ status: "noHousehold", user: info.user });
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toEqual(info);
    vi.stubGlobal("fetch", vi.fn(async () => json(ready)));
    await accountStore.refresh();
    expect(accountStore.get()).toEqual({ status: "ready", user: ready.user, household: ready.household });
  });

  it("falls back to the cache when offline, signedOut when there is none", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    await accountStore.refresh();
    expect(accountStore.get().status).toBe("signedOut");
    await settingsRepo.set(SETTING_KEYS.account, ready);
    await accountStore.refresh();
    expect(accountStore.get().status).toBe("ready");
  });

  it("falls back to the cache on a 5xx", async () => {
    await settingsRepo.set(SETTING_KEYS.account, ready);
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "internal" }, 500)));
    await accountStore.refresh();
    expect(accountStore.get().status).toBe("ready");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 502, headers: { "content-type": "text/html" } })));
    await accountStore.refresh();
    expect(accountStore.get().status).toBe("ready");
  });

  it("a 401 signs out, clears the cache and toasts once if the user had been signed in", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(ready)));
    await accountStore.refresh();
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "unauthorized" }, 401)));
    await accountStore.refresh();
    expect(accountStore.get().status).toBe("signedOut");
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toBeNull();
    expect(toast.error).toHaveBeenCalledWith("登入已過期,請重新登入");
    vi.mocked(toast.error).mockClear();
    await accountStore.refresh();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("with init(), a cold-start 401 from /api/me toasts nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "unauthorized" }, 401)));
    cleanup = accountStore.init();
    await vi.waitFor(() => expect(accountStore.get().status).toBe("signedOut"));
    await accountStore.refresh();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("with init(), a 401 after being signed in toasts exactly once", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(ready)));
    cleanup = accountStore.init();
    await vi.waitFor(() => expect(accountStore.get().status).toBe("ready"));
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "unauthorized" }, 401)));
    await accountStore.refresh();
    expect(accountStore.get().status).toBe("signedOut");
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it("init() runs once and refreshes when the page becomes visible", async () => {
    const fetchMock = vi.fn(async () => json(ready));
    vi.stubGlobal("fetch", fetchMock);
    cleanup = accountStore.init();
    const again = accountStore.init();
    await vi.waitFor(() => expect(accountStore.get().status).toBe("ready"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    again();
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it("notifies subscribers on every change and signOut posts to the API", async () => {
    const cb = vi.fn();
    const off = accountStore.subscribe(cb);
    const fetchMock = vi.fn(async (url: string) => (url === "/api/auth/logout" ? new Response(null, { status: 204 }) : json(ready)));
    vi.stubGlobal("fetch", fetchMock);
    await accountStore.refresh();
    await accountStore.signOut();
    expect(cb).toHaveBeenCalledTimes(2);
    expect(accountStore.get().status).toBe("signedOut");
    expect(fetchMock.mock.calls.some(([url]) => url === "/api/auth/logout")).toBe(true);
    off();
  });

  it("with init(), signing out with an already-expired session does not toast", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(ready)));
    cleanup = accountStore.init();
    await vi.waitFor(() => expect(accountStore.get().status).toBe("ready"));
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "unauthorized" }, 401)));
    await accountStore.signOut();
    expect(accountStore.get().status).toBe("signedOut");
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("signIn navigates to the start route with the return path", () => {
    accountStore.signIn("/join/abc");
    expect(assignLocation).toHaveBeenCalledWith("/api/auth/google/start?return=%2Fjoin%2Fabc");
  });
});
