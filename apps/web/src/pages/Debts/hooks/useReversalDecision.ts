import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  approveSettlementReversal,
  rejectSettlementReversal,
  cancelSettlementReversal
} from "../../../services/debts.client";
import type { ReversalConsent } from "../../../types/debts.types";

/** Resolves reversal attempts and refreshes ledger caches after approval may remove transactions. `onResolved` receives each outcome message so a parent that outlives the card can show it. */
export function useReversalDecision(onResolved?: (message: string) => void) {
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
      onResolved?.(data.message);
      return refresh(true);
    }
  });
  const reject = useMutation({
    mutationFn: rejectSettlementReversal,
    onSuccess: () => {
      onResolved?.("Reversal rejected.");
      return refresh(false);
    }
  });
  const cancel = useMutation({
    mutationFn: cancelSettlementReversal,
    onSuccess: () => {
      onResolved?.("Reversal cancelled.");
      return refresh(false);
    }
  });
  return { approve, reject, cancel };
}
