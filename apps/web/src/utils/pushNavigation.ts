import { routes } from "../constants/routes";
import { safeRedirect } from "./safeRedirect";

// Must match PENDING_CACHE / PENDING_KEY in public/sw.js, which writes the entry this module reads.
const PENDING_CACHE = "flowledger-pending-navigation";
const PENDING_KEY = "/__pending-navigation";
const PENDING_TTL_MS = 2 * 60 * 1000;

/** Where a push click should land: its same-origin record URL, else the Notifications page highlighting the notification, else the root. */
export interface PushDestination {
  url: string;
  notificationId: string | null;
}

/**
 * Validates a push-click target and sets `notificationId` on it (replacing any other value, keeping a hash fragment) so the
 * destination page can link back to the notification if the record is gone. An unsafe or missing URL falls back to
 * `/notifications?notificationId=<id>` (or `/` without an id).
 */
export function resolvePushDestination(url: unknown, notificationId: unknown): PushDestination {
  const id = typeof notificationId === "string" && notificationId ? notificationId : null;
  const fallback = id ? `${routes.notifications}?notificationId=${encodeURIComponent(id)}` : routes.dashboard;
  if (typeof url !== "string") return { url: fallback, notificationId: id };
  const safe = safeRedirect(url, "");
  if (!safe) return { url: fallback, notificationId: id };
  if (!id) return { url: safe, notificationId: null };
  const parsed = new URL(safe, "http://localhost");
  parsed.searchParams.set("notificationId", id);
  return { url: `${parsed.pathname}${parsed.search}${parsed.hash}`, notificationId: id };
}

let inFlight: Promise<PushDestination | null> | null = null;

async function claimPending(now: number): Promise<PushDestination | null> {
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

/**
 * Reads and clears the click target the service worker stashed; `null` when absent, expired or malformed. Concurrent callers
 * share one in-flight claim, because Cache `match` then `delete` is not atomic and two callers would both get the entry.
 */
export function consumePendingNavigation(now = Date.now()): Promise<PushDestination | null> {
  if (typeof caches === "undefined") return Promise.resolve(null);
  if (!inFlight) {
    inFlight = claimPending(now).finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}

/** Drops any stashed click target, so a different user signing in next is never sent to the previous user's destination. */
export async function clearPendingNavigation(): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    await (await caches.open(PENDING_CACHE)).delete(PENDING_KEY);
  } catch {
    // Cache storage can be unavailable; there is then nothing stashed to clear.
  }
}
