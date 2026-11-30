import { deletePushSubscription } from "../services/push.client";
import { unsubscribeThisDevice } from "./pushDevice";

/** Best-effort sign-out cleanup: drops this device's push subscription locally and on the server so the next user of the browser gets nothing. Never throws. */
export async function revokeThisDevicePush(): Promise<void> {
  try {
    const endpoint = await unsubscribeThisDevice();
    if (endpoint) await deletePushSubscription(endpoint);
  } catch {
    // Sign-out must not fail on push cleanup; a stale server row is removed when the push service reports it gone.
  }
}
