/* global self */
/* FlowLedger service worker: Web Push display, app badge and notification click routing only (no caching). */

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
  const requested = event.notification.data && event.notification.data.url;
  const url = isSafeRelativeUrl(requested) ? requested : "/";

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const existing = windows[0];
      if (!existing) {
        await self.clients.openWindow(url);
        return;
      }
      await existing.focus();
      existing.postMessage({ type: "flowledger:navigate", url });
    })()
  );
});
