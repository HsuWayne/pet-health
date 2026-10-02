import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, NetworkError } from "@/data/api";
import { db } from "@/data/db";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import type { AccountInfo } from "@/domain/sync/types";
import { accountStore } from "@/sync/account";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { toast } from "sonner";

vi.mock("@/platform/navigate", () => ({ assignLocation: vi.fn() }));
import { assignLocation } from "@/platform/navigate";

vi.mock("@/platform/passkey", () => ({ getPasskey: vi.fn() }));
import { getPasskey } from "@/platform/passkey";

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

  describe("signInWithPasskey", () => {
    const assertion = { id: "cred", response: {} };
    /** Answers the two passkey routes; everything else is a 404. */
    function passkeyApi(verify: () => Response, options: () => Response = () => json({ challenge: "c" })) {
      const mock = vi.fn(async (url: string, _init?: RequestInit) => (url === "/api/auth/passkey/options" ? options() : url === "/api/auth/passkey/verify" ? verify() : json({ error: "not_found" }, 404)));
      vi.stubGlobal("fetch", mock);
      return mock;
    }

    beforeEach(() => {
      vi.mocked(getPasskey).mockReset();
    });

    it("signs in, caches the account and notifies subscribers", async () => {
      vi.mocked(getPasskey).mockResolvedValue(assertion as never);
      const fetchMock = passkeyApi(() => json(ready));
      const cb = vi.fn();
      const off = accountStore.subscribe(cb);
      expect(await accountStore.signInWithPasskey()).toBe(true);
      expect(accountStore.get()).toEqual({ status: "ready", user: ready.user, household: ready.household });
      expect(await settingsRepo.get(SETTING_KEYS.account, null)).toEqual(ready);
      expect(cb).toHaveBeenCalledTimes(1);
      expect(getPasskey).toHaveBeenCalledWith({ challenge: "c" });
      const verifyCall = fetchMock.mock.calls.find(([url]) => url === "/api/auth/passkey/verify");
      expect(JSON.parse(verifyCall![1]!.body as string)).toEqual(assertion);
      off();
    });

    it("returns false and changes nothing when the prompt is cancelled", async () => {
      vi.mocked(getPasskey).mockResolvedValue(null);
      const fetchMock = passkeyApi(() => json(ready));
      expect(await accountStore.signInWithPasskey()).toBe(false);
      expect(accountStore.get().status).toBe("unknown");
      expect(fetchMock.mock.calls.some(([url]) => url === "/api/auth/passkey/verify")).toBe(false);
    });

    it("throws the API error when the server rejects the passkey", async () => {
      vi.mocked(getPasskey).mockResolvedValue(assertion as never);
      passkeyApi(() => json({ error: "passkey_failed" }, 400));
      await expect(accountStore.signInWithPasskey()).rejects.toMatchObject({ status: 400, code: "passkey_failed" });
      expect(accountStore.get().status).toBe("unknown");
      expect(await settingsRepo.get(SETTING_KEYS.account, null)).toBeNull();
    });

    it("throws a 429 from the options step without prompting", async () => {
      passkeyApi(() => json(ready), () => json({ error: "rate_limited" }, 429));
      const err = await accountStore.signInWithPasskey().catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(429);
      expect(getPasskey).not.toHaveBeenCalled();
    });

    it("throws NetworkError when offline", async () => {
      vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
      await expect(accountStore.signInWithPasskey()).rejects.toBeInstanceOf(NetworkError);
    });
  });

  it("signOutAll posts to logout-all and ends up signed out with the cache cleared", async () => {
    const fetchMock = vi.fn(async (url: string) => (url === "/api/auth/logout-all" ? new Response(null, { status: 204 }) : json(ready)));
    vi.stubGlobal("fetch", fetchMock);
    await accountStore.refresh();
    await accountStore.signOutAll();
    expect(accountStore.get().status).toBe("signedOut");
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => url === "/api/auth/logout-all")).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("signOutAll keeps the account when the request cannot be sent", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(ready)));
    await accountStore.refresh();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    await expect(accountStore.signOutAll()).rejects.toBeInstanceOf(NetworkError);
    expect(accountStore.get().status).toBe("ready");
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toEqual(ready);
  });

  it("deleteAccount sends DELETE /api/me and ends up signed out without the expiry toast", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => (url === "/api/me" && init?.method === "DELETE" ? new Response(null, { status: 204 }) : json(ready)));
    vi.stubGlobal("fetch", fetchMock);
    cleanup = accountStore.init();
    await vi.waitFor(() => expect(accountStore.get().status).toBe("ready"));
    await accountStore.deleteAccount();
    expect(accountStore.get().status).toBe("signedOut");
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("deleteAccount does not report success when the session had already expired", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(ready)));
    cleanup = accountStore.init();
    await vi.waitFor(() => expect(accountStore.get().status).toBe("ready"));
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "unauthorized" }, 401)));
    await expect(accountStore.deleteAccount()).rejects.toMatchObject({ status: 401 });
    expect(accountStore.get().status).toBe("signedOut");
  });

  it("a late 401 while the cache is being cleared does not toast an expiry after deleteAccount", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => (url === "/api/me" && init?.method === "DELETE" ? new Response(null, { status: 204 }) : json(ready))));
    await accountStore.refresh();
    vi.spyOn(settingsRepo, "remove").mockImplementationOnce(async () => {
      await accountStore.expire();
    });
    await accountStore.deleteAccount();
    expect(toast.error).not.toHaveBeenCalledWith("登入已過期,請重新登入");
    expect(accountStore.get().status).toBe("signedOut");
  });

  it("a late 401 while the cache is being cleared does not toast an expiry after signOutAll", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url === "/api/auth/logout-all" ? new Response(null, { status: 204 }) : json(ready))));
    await accountStore.refresh();
    vi.spyOn(settingsRepo, "remove").mockImplementationOnce(async () => {
      await accountStore.expire();
    });
    await accountStore.signOutAll();
    expect(toast.error).not.toHaveBeenCalledWith("登入已過期,請重新登入");
    expect(accountStore.get().status).toBe("signedOut");
  });

  it("deleteAccount keeps the account when the request fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(ready)));
    await accountStore.refresh();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    await expect(accountStore.deleteAccount()).rejects.toBeInstanceOf(NetworkError);
    expect(accountStore.get().status).toBe("ready");
    expect(await settingsRepo.get(SETTING_KEYS.account, null)).toEqual(ready);
  });
});
