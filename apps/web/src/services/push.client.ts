import type { PushConfig } from "@flowledger/shared";
import { apiRequest } from "./api.client";

/** Fetches whether browser push is enabled on the server and its VAPID public key. */
export function getPushConfig() {
  return apiRequest<PushConfig>("/push/config");
}

/** Registers this device's push subscription for the signed-in user. */
export function savePushSubscription(subscription: PushSubscription) {
  const { endpoint, keys } = subscription.toJSON() as {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  };
  return apiRequest<{ ok: true }>("/push/subscriptions", {
    method: "POST",
    body: { endpoint, keys, userAgent: navigator.userAgent.slice(0, 512) }
  });
}

/** Removes the push subscription with this endpoint from the signed-in user. */
export function deletePushSubscription(endpoint: string) {
  return apiRequest<void>("/push/subscriptions", { method: "DELETE", body: { endpoint } });
}
