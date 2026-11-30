import { z } from "zod";

/** Body of `POST /push/subscriptions`: a browser `PushSubscription.toJSON()` plus an optional user agent label. */
export const pushSubscribeSchema = z.object({
  endpoint: z.string().url().max(2048),
  keys: z.object({
    p256dh: z.string().min(1).max(256),
    auth: z.string().min(1).max(256)
  }),
  userAgent: z.string().max(512).optional()
});

export type PushSubscribeInput = z.infer<typeof pushSubscribeSchema>;

/** Body of `DELETE /push/subscriptions`. */
export const pushUnsubscribeSchema = z.object({
  endpoint: z.string().url().max(2048)
});

export type PushUnsubscribeInput = z.infer<typeof pushUnsubscribeSchema>;

/** Response of `GET /push/config`; `publicKey` is present only when push is enabled. */
export type PushConfig = { enabled: boolean; publicKey?: string };
