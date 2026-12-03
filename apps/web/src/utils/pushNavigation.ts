import { routes } from "../constants/routes";
import { safeRedirect } from "./safeRedirect";

const PENDING_CACHE = "flowledger-pending-navigation";
const PENDING_KEY = "/__pending-navigation";
const PENDING_TTL_MS = 2 * 60 * 1000;

/** Where a push click should land: its same-origin record URL, else the Notifications page highlighting the notification, else the root. */
export interface PushDestination {
  url: string;
  notificationId: string | null;
}

/** Validates a push-click target and appends `notificationId` so the destination page can link back to the notification if the record is gone; an unsafe or missing URL falls back to `/notifications?notificationId=<id>` (or `/` without an id). */
export function resolvePushDestination(url: unknown, notificationId: unknown): PushDestination {
  const id = typeof notificationId === "string" && notificationId ? notificationId : null;
  const fallback = id ? `${routes.notifications}?notificationId=${encodeURIComponent(id)}` : routes.dashboard;
  if (typeof url !== "string") return { url: fallback, notificationId: id };
  const safe = safeRedirect(url, "");
  if (!safe) return { url: fallback, notificationId: id };
  const withId =
    id && !/[?&]notificationId=/.test(safe)
      ? `${safe}${safe.includes("?") ? "&" : "?"}notificationId=${encodeURIComponent(id)}`
      : safe;
  return { url: withId, notificationId: id };
}

/** Reads and clears the click target the service worker stashed; `null` when absent, expired or malformed. */
export async function consumePendingNavigation(now = Date.now()): Promise<PushDestination | null> {
  if (typeof caches === "undefined") return null;
  try {
    const cache = await caches.open(PENDING_CACHE);
    const response = await cache.match(PENDING_KEY);
    if (!response) return null;
    await cache.delete(PENDING_KEY);
    const stored = (await response.json()) as { url?: unknown; notificationId?: unknown; at?: unknown };
    if (typeof stored.at !== "number" || now - stored.at > PENDING_TTL_MS) return null;
    return resolvePushDestination(stored.url, stored.notificationId);
  } catch {
    return null;
  }
}
