import { describeError } from "../../utils/describeError.js";
import { dispatchPendingPushes } from "./services/dispatch.service.js";
import { isPushEnabled } from "./utils/pushSender.js";

const INTERVAL_MS = 15_000;

/** Starts the periodic push dispatcher when VAPID is configured; returns a stop function. Ticks never overlap. */
export function startPushDispatchScheduler(): () => void {
  if (!isPushEnabled()) return () => {};

  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    dispatchPendingPushes()
      .catch((error) => console.error("Push dispatch failed", describeError(error)))
      .finally(() => {
        running = false;
      });
  }, INTERVAL_MS);
  return () => clearInterval(timer);
}
