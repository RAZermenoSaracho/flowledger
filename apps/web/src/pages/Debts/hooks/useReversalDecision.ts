import { useMutation, useQueryClient } from "@tanstack/react-query";
import { routes } from "../../../constants/routes";
import {
  approveSettlementReversal,
  rejectSettlementReversal,
  cancelSettlementReversal
} from "../../../services/debts.client";
import type { ReversalConsent } from "../../../types/debts.types";
import type { ReversalFeedback } from "../types/debts.types";

/**
 * Resolves reversal attempts and refreshes ledger caches after approval may remove transactions. Every outcome
 * (including a 409 "already processed", which also refreshes) is reported through `onFeedback`, which should live in
 * a parent that outlives the card. Each mutation stays pending until its refetch finishes, so `isBusy` guards double submits.
 * `debtPath`, when given, is linked from reject and cancel outcomes so the user can see the attempt in the debt's history.
 */
export function useReversalDecision(
  onFeedback: (feedback: ReversalFeedback) => void,
  debtPath?: string
) {
  const historyLink = debtPath
    ? { to: debtPath, label: "View the settlement history" }
    : undefined;
  const client = useQueryClient();
  async function refresh(approved: boolean) {
    const keys = [
      "debts",
      "shared-expenses",
      "notifications",
      ...(approved ? ["transactions", "accounts"] : [])
    ];
    await Promise.all(
      keys.map((key) => client.invalidateQueries({ queryKey: [key] }))
    );
  }
  function failed(error: Error) {
    onFeedback({ kind: "error", message: error.message });
    return refresh(false);
  }
  const approve = useMutation({
    mutationFn: ({ id, ...consent }: ReversalConsent & { id: string }) =>
      approveSettlementReversal(id, consent),
    onSuccess: (data) => {
      const settlementId = data.reversal.settlementRequestId;
      onFeedback({
        kind: "success",
        message: data.message,
        link: settlementId
          ? {
              to: `${routes.debts}?tab=settled&settlementId=${encodeURIComponent(settlementId)}`,
              label: "View the reversed settlement in Settled History"
            }
          : undefined
      });
      return refresh(true);
    },
    onError: failed
  });
  const reject = useMutation({
    mutationFn: rejectSettlementReversal,
    onSuccess: () => {
      onFeedback({
        kind: "success",
        message: "Reversal rejected. The settlement stays as it was.",
        link: historyLink
      });
      return refresh(false);
    },
    onError: failed
  });
  const cancel = useMutation({
    mutationFn: cancelSettlementReversal,
    onSuccess: () => {
      onFeedback({
        kind: "success",
        message: "Reversal request cancelled. The settlement stays as it was.",
        link: historyLink
      });
      return refresh(false);
    },
    onError: failed
  });
  return {
    approve,
    reject,
    cancel,
    isBusy: approve.isPending || reject.isPending || cancel.isPending
  };
}
