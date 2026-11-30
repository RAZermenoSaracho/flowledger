import { z } from "zod";
import { PUSH_ENDPOINT_HOSTS } from "../constants/index.js";

/** Whether `endpoint` is an https URL on a known push service host (no IP literals, no localhost, no custom ports tricks via userinfo). */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_ENDPOINT_HOSTS.some((pattern) =>
    pattern.startsWith("*.") ? host.endsWith(pattern.slice(1)) : host === pattern
  );
}

/** A push subscription endpoint on an allowlisted push service host. */
export const pushEndpointSchema = z
  .string()
  .url()
  .max(2048)
  .refine(isAllowedPushEndpoint, { message: "Unsupported push service endpoint" });

/** Body of `POST /push/subscriptions`: a browser `PushSubscription.toJSON()` plus an optional user agent label. */
export const pushSubscribeSchema = z.object({
  endpoint: pushEndpointSchema,
  keys: z.object({
    p256dh: z.string().min(1).max(256),
    auth: z.string().min(1).max(256)
  }),
  userAgent: z.string().max(512).optional()
});

export type PushSubscribeInput = z.infer<typeof pushSubscribeSchema>;

/** Body of `DELETE /push/subscriptions`. */
export const pushUnsubscribeSchema = z.object({
  endpoint: pushEndpointSchema
});

export type PushUnsubscribeInput = z.infer<typeof pushUnsubscribeSchema>;

/** Response of `GET /push/config`; `publicKey` is present only when push is enabled. */
export type PushConfig = { enabled: boolean; publicKey?: string };
