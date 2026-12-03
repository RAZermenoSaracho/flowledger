import { useCallback, useState } from "react";
import type { ReversalFeedback } from "../types/debts.types";

/**
 * Holds the latest reversal decision outcome at page level, so it survives the decided card unmounting after
 * the refetch and tab switches. A newer outcome replaces the previous one; `dismiss` clears it.
 */
export function useReversalFeedback() {
  const [feedback, setFeedback] = useState<ReversalFeedback | null>(null);
  const dismiss = useCallback(() => setFeedback(null), []);
  return { feedback, show: setFeedback, dismiss };
}
