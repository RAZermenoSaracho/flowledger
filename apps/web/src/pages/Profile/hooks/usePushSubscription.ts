import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { deletePushSubscription, getPushConfig, savePushSubscription } from "../../../services/push.client";
import {
  getCurrentSubscription,
  getPushSupport,
  subscribeThisDevice,
  unsubscribeThisDevice
} from "../../../utils/pushDevice";

/** What the Browser notifications toggle should show for this device. */
export type PushStatus =
  | "loading"
  | "server-disabled"
  | "unsupported"
  | "install-required"
  | "blocked"
  | "off"
  | "on";

/**
 * Per-device browser push state and actions. `enable` must be called from a user gesture because it requests notification
 * permission; `disable` unsubscribes only this device and leaves in-app notifications untouched.
 */
export function usePushSubscription() {
  const support = getPushSupport();
  const configQuery = useQuery({ queryKey: ["push", "config"], queryFn: getPushConfig });
  const [subscribed, setSubscribed] = useState<boolean | null>(support === "supported" ? null : false);
  const [permission, setPermission] = useState<NotificationPermission>(
    support === "supported" ? Notification.permission : "default"
  );
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (support !== "supported") return;
    let cancelled = false;
    getCurrentSubscription()
      .then((subscription) => !cancelled && setSubscribed(subscription !== null))
      .catch(() => !cancelled && setSubscribed(false));
    return () => {
      cancelled = true;
    };
  }, [support]);

  const enable = useCallback(async () => {
    const publicKey = configQuery.data?.publicKey;
    if (!publicKey) return;
    setIsBusy(true);
    setError(null);
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== "granted") return;
      let subscription: PushSubscription;
      try {
        subscription = await subscribeThisDevice(publicKey);
      } catch (cause) {
        const reason = cause instanceof Error && cause.message ? ` (${cause.message})` : "";
        setError(`This browser could not create a push subscription${reason}. Reload the page and try again.`);
        return;
      }
      try {
        await savePushSubscription(subscription);
      } catch {
        await subscription.unsubscribe().catch(() => false);
        setError("FlowLedger could not save this device. Check your connection and try again.");
        return;
      }
      setSubscribed(true);
    } catch {
      setError("Could not turn on browser notifications. Try again.");
    } finally {
      setIsBusy(false);
    }
  }, [configQuery.data?.publicKey]);

  const disable = useCallback(async () => {
    setIsBusy(true);
    setError(null);
    try {
      const endpoint = await unsubscribeThisDevice();
      if (endpoint) await deletePushSubscription(endpoint);
      setSubscribed(false);
    } catch {
      setError("Could not turn off browser notifications. Try again.");
    } finally {
      setIsBusy(false);
    }
  }, []);

  let status: PushStatus;
  if (support !== "supported") status = support;
  else if (configQuery.isLoading || subscribed === null) status = "loading";
  else if (!configQuery.data?.enabled) status = "server-disabled";
  else if (permission === "denied") status = "blocked";
  else status = subscribed && permission === "granted" ? "on" : "off";

  return { status, isBusy, error, enable, disable };
}
