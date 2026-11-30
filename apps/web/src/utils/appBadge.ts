/** Mirrors the unread count onto the installed app icon via the Badging API; a silent no-op where it is unsupported. */
export async function syncAppBadge(unreadCount: number): Promise<void> {
  const nav = navigator as Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (unreadCount > 0 && nav.setAppBadge) await nav.setAppBadge(unreadCount);
    else if (unreadCount <= 0 && nav.clearAppBadge) await nav.clearAppBadge();
  } catch {
    // Badging is permission- and install-dependent; failure must never affect the UI.
  }
}
