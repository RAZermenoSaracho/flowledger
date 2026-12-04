import type { PushConfig } from "@flowledger/shared";
import { env } from "../../../config/env.js";
import { isPushEnabled } from "../utils/pushSender.js";

/** Returns whether browser push is available and the VAPID public key the browser needs to subscribe. */
export function getPushConfig(): PushConfig {
  return isPushEnabled() ? { enabled: true, publicKey: env.VAPID_PUBLIC_KEY } : { enabled: false };
}
