/* global self, Response */
/* FlowLedger service worker: Web Push display, app badge and notification click routing only (no caching). */

// Must match PENDING_CACHE / PENDING_KEY in src/utils/pushNavigation.ts, which reads the entry written here.
const PENDING_CACHE = "flowledger-pending-navigation";
const PENDING_KEY = "/__pending-navigation";

function isSafeRelativeUrl(url) {
  return typeof url === "string" && url.startsWith("/") && !url.startsWith("//") && !url.startsWith("/\\");
}

/** iOS/iPadOS WebKit revokes push permission when a push shows no notification, so never suppress there. */
function mustAlwaysShow() {
  return /iPad|iPhone|iPod/.test(self.navigator.userAgent);
}

async function updateBadge(unreadCount) {
  const nav = self.navigator;
  if (typeof unreadCount !== "number") return;
  try {
    if (unreadCount > 0 && nav.setAppBadge) await nav.setAppBadge(unreadCount);
    else if (nav.clearAppBadge) await nav.clearAppBadge();
  } catch {
    // Badge support varies by platform and install state; failing to set it must not block the notification.
  }
}

/** Same-origin check for a notification target; anything else falls back to the Notifications page (or the root). */
function resolveTarget(data) {
  const notificationId = data && typeof data.notificationId === "string" && data.notificationId ? data.notificationId : null;
  const requested = data && data.url;
  if (isSafeRelativeUrl(requested) && new URL(requested, self.location.origin).origin === self.location.origin) {
    return { url: requested, notificationId };
  }
  return { url: notificationId ? `/notifications?notificationId=${encodeURIComponent(notificationId)}` : "/", notificationId };
}

/**
 * Stores the click target where the app can read it on its next start or resume. iOS may ignore the `openWindow` URL (launching
 * the manifest `start_url`) and drops messages to a page that is not listening yet, so the message alone is not reliable.
 */
async function stashPending(target) {
  try {
    const cache = await self.caches.open(PENDING_CACHE);
    await cache.put(PENDING_KEY, new Response(JSON.stringify({ ...target, at: Date.now() })));
  } catch {
    // Cache storage can be unavailable; the message / openWindow paths still work.
  }
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let payload;
  try {
    payload = event.data.json();
  } catch {
    return;
  }
  const data = payload.data || {};

  event.waitUntil(
    (async () => {
      await updateBadge(data.unreadCount);
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const focused = windows.find((client) => client.focused);
      if (focused && !mustAlwaysShow()) {
        focused.postMessage({ type: "flowledger:push", notificationId: data.notificationId });
        return;
      }
      await self.registration.showNotification(payload.title || "FlowLedger", {
        body: payload.body,
        tag: payload.tag,
        icon: "/icon-192.png",
        data
      });
    })()
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = resolveTarget(event.notification.data);

  event.waitUntil(
    (async () => {
      await stashPending(target);
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const existing = windows.find((client) => client.focused) || windows[0];
      if (!existing) {
        try {
          await self.clients.openWindow(target.url);
        } catch {
          // The stashed target is picked up when the app is launched manually.
        }
        return;
      }
      // postMessage first: on iOS focus() can reject and WindowClient.navigate() is unsupported, so neither may gate navigation.
      existing.postMessage({ type: "flowledger:navigate", ...target });
      try {
        await existing.focus();
      } catch {
        // Not permitted in some lifecycle states; the app also reads the stashed target when it becomes visible.
      }
    })()
  );
});
