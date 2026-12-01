import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  approveSettlementReversal,
  rejectSettlementReversal,
  cancelSettlementReversal
} from "../../../services/debts.client";
import type { ReversalConsent } from "../../../types/debts.types";

/** Resolves reversal attempts and refreshes ledger caches after approval may remove transactions. */
export function useReversalDecision(onApproved?: (message: string) => void) {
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
  const approve = useMutation({
    mutationFn: ({ id, ...consent }: ReversalConsent & { id: string }) =>
      approveSettlementReversal(id, consent),
    onSuccess: (data) => {
      onApproved?.(data.message);
      return refresh(true);
    }
  });
  const reject = useMutation({
    mutationFn: rejectSettlementReversal,
    onSuccess: () => refresh(false)
  });
  const cancel = useMutation({
    mutationFn: cancelSettlementReversal,
    onSuccess: () => refresh(false)
  });
  return { approve, reject, cancel };
}
