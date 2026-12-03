import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../../hooks/useAuth";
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
 * Per-device browser push state and actions. The status is `on` only once the server has confirmed this device: when the
 * server has push enabled, an existing browser subscription is re-registered (upsert) on load, and `sync-failed` (with
 * `retry`) is reported if that fails. A re-sync is dropped when the user toggles the device, changes or logs out.
 * `enable` must be called from a user gesture because it requests notification permission; `disable` unsubscribes only
 * this device and leaves in-app notifications untouched.
 */
export function usePushSubscription() {
  const support = getPushSupport();
  const configQuery = useQuery({ queryKey: ["push", "config"], queryFn: getPushConfig });
  const serverEnabled = configQuery.data?.enabled === true;
  const userId = useAuth().user?.id ?? null;
  const generation = useRef(0);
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
    const refresh = () => setPermission(Notification.permission);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [support]);

  useEffect(() => {
    if (support !== "supported" || !serverEnabled || !userId) return;
    const mine = ++generation.current;
    const isCurrent = () => generation.current === mine;
    setSyncFailed(false);
    (async () => {
      const subscription = await getCurrentSubscription();
      if (!isCurrent()) return;
      if (subscription && Notification.permission === "granted") {
        try {
          await savePushSubscription(subscription);
        } catch {
          if (isCurrent()) setSyncFailed(true);
        }
      }
      if (isCurrent()) setSubscribed(subscription !== null);
    })().catch(() => isCurrent() && setSubscribed(false));
    return () => {
      generation.current += 1;
    };
  }, [support, serverEnabled, userId, syncAttempt]);

  const retry = useCallback(() => {
    setSubscribed(null);
    setSyncAttempt((n) => n + 1);
  }, []);

  const enable = useCallback(async () => {
    const publicKey = configQuery.data?.publicKey;
    if (!publicKey) return;
    generation.current += 1;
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
    generation.current += 1;
    setIsBusy(true);
    setError(null);
    try {
      const endpoint = await unsubscribeThisDevice();
      if (endpoint) await deletePushSubscription(endpoint);
      setSyncFailed(false);
      setSubscribed(false);
    } catch {
      setError("Could not turn off browser notifications. Try again.");
    } finally {
      setIsBusy(false);
    }
  }, []);

  let status: PushStatus;
  if (support !== "supported") status = support;
  else if (configQuery.isLoading) status = "loading";
  else if (!serverEnabled) status = "server-disabled";
  else if (subscribed === null) status = "loading";
  else if (permission === "denied") status = "blocked";
  else if (syncFailed) status = "sync-failed";
  else status = subscribed && permission === "granted" ? "on" : "off";

  return { status, isBusy, error, enable, disable, retry };
}
