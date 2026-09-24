import { afterEach, describe, expect, it, vi } from "vitest";
import { getBadgePermission, requestBadgePermission, setAppBadge, subscribeBadgePermission } from "@/platform/badge";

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

describe("badge permission", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is unsupported without the Notification or Badging API", async () => {
    vi.stubGlobal("navigator", { setAppBadge: async () => undefined });
    vi.stubGlobal("Notification", undefined);
    expect(getBadgePermission()).toBe("unsupported");
    vi.stubGlobal("Notification", { permission: "default", requestPermission: async () => "granted" });
    vi.stubGlobal("navigator", {});
    expect(getBadgePermission()).toBe("unsupported");
    expect(await requestBadgePermission()).toBe("unsupported");
  });

  it("asks for notification permission and notifies subscribers with the new state", async () => {
    const notification = {
      permission: "default" as NotificationPermission,
      requestPermission: vi.fn(async () => {
        notification.permission = "granted";
        return "granted" as NotificationPermission;
      }),
    };
    vi.stubGlobal("Notification", notification);
    vi.stubGlobal("navigator", { setAppBadge: async () => undefined });
    expect(getBadgePermission()).toBe("default");
    const listener = vi.fn();
    const unsubscribe = subscribeBadgePermission(listener);
    expect(await requestBadgePermission()).toBe("granted");
    expect(notification.requestPermission).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
    await requestBadgePermission();
    expect(listener).toHaveBeenCalledOnce();
  });
});
