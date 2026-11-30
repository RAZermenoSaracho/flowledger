import * as webpush from "web-push";
import { env } from "../../../config/env.js";

/** Subscription fields needed to address one device. */
export type PushTarget = { endpoint: string; p256dh: string; auth: string };

/** Whether all three VAPID variables are configured, i.e. push can be sent and offered to users. */
export function isPushEnabled(): boolean {
  return Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT);
}

/** Sends one encrypted Web Push message; rejects with a `statusCode` error when the push service refuses (404/410 mean the subscription is gone). */
export async function sendPush(target: PushTarget, payload: object): Promise<void> {
  await webpush.sendNotification(
    { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
    JSON.stringify(payload),
    {
      TTL: 3600,
      timeout: 10_000,
      vapidDetails: {
        subject: env.VAPID_SUBJECT!,
        publicKey: env.VAPID_PUBLIC_KEY!,
        privateKey: env.VAPID_PRIVATE_KEY!
      }
    }
  );
}
