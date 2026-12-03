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
  | "sync-failed"
  | "off"
  | "on";

/**
 * Per-device browser push state and actions. The status is `on` only once the server has confirmed this device: on load, an
 * existing browser subscription is re-registered (upsert) and `sync-failed` is reported, with `retry`, if that fails. `enable` must be called from a user gesture because it requests notification
 * permission; `disable` unsubscribes only this device and leaves in-app notifications untouched.
 */
export function usePushSubscription() {
  const support = getPushSupport();
  const configQuery = useQuery({ queryKey: ["push", "config"], queryFn: getPushConfig });
  const [subscribed, setSubscribed] = useState<boolean | null>(support === "supported" ? null : false);
  const [permission, setPermission] = useState<NotificationPermission>(
    support === "supported" ? Notification.permission : "default"
  );
  const [syncFailed, setSyncFailed] = useState(false);
  const [syncAttempt, setSyncAttempt] = useState(0);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (support !== "supported") return;
    let cancelled = false;
    setSyncFailed(false);
    (async () => {
      const subscription = await getCurrentSubscription();
      if (subscription && Notification.permission === "granted") {
        try {
          await savePushSubscription(subscription);
        } catch {
          if (!cancelled) setSyncFailed(true);
        }
      }
      if (!cancelled) setSubscribed(subscription !== null);
    })().catch(() => !cancelled && setSubscribed(false));
    return () => {
      cancelled = true;
    };
  }, [support, syncAttempt]);

  const retry = useCallback(() => {
    setSubscribed(null);
    setSyncAttempt((n) => n + 1);
  }, []);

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
      setSyncFailed(false);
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
  else if (syncFailed) status = "sync-failed";
  else status = subscribed && permission === "granted" ? "on" : "off";

  return { status, isBusy, error, enable, disable, retry };
}
