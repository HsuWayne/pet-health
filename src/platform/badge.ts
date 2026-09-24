type BadgeNavigator = Navigator & {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

/** Badging API (iOS 16.4+ home-screen web apps). Unsupported or not installed: silently does nothing. */
export async function setAppBadge(count: number): Promise<void> {
  const nav = navigator as BadgeNavigator;
  try {
    if (count > 0) await nav.setAppBadge?.(count);
    else await nav.clearAppBadge?.();
  } catch {
    // Not installed to the home screen, or the platform refused; the in-app list still works.
  }
}

/**
 * iOS only draws the badge once the web app holds notification permission (WebKit blog,
 * "Badging for Home Screen Web Apps"); the app never sends a push, the permission is only the switch.
 */
export type BadgePermission = "granted" | "denied" | "default" | "unsupported";

const listeners = new Set<() => void>();

export function getBadgePermission(): BadgePermission {
  if (typeof Notification === "undefined" || typeof (navigator as BadgeNavigator).setAppBadge !== "function") return "unsupported";
  return Notification.permission;
}

/** For useSyncExternalStore: fires after requestBadgePermission settles. */
export function subscribeBadgePermission(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

/** Must be called from a user gesture (a tap). */
export async function requestBadgePermission(): Promise<BadgePermission> {
  if (getBadgePermission() === "unsupported") return "unsupported";
  try {
    await Notification.requestPermission();
  } catch {
    // Older callback-style API or a platform refusal: fall through and report the current state.
  }
  const state = getBadgePermission();
  listeners.forEach((cb) => cb());
  return state;
}
