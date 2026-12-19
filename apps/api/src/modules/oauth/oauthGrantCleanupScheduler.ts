import { describeError } from "../../utils/describeError.js";
import { deleteAbandonedGrants } from "./services/delete.service.js";

const INTERVAL_MS = 60 * 60 * 1000;

/** Starts the hourly cleanup of abandoned OAuth grants; returns a stop function. Ticks never overlap. */
export function startOAuthGrantCleanupScheduler(): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    deleteAbandonedGrants()
      .catch((error) => console.error("OAuth grant cleanup failed", describeError(error)))
      .finally(() => {
        running = false;
      });
  }, INTERVAL_MS);
  return () => clearInterval(timer);
}
