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
