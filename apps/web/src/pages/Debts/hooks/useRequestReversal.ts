import { useMutation, useQueryClient } from "@tanstack/react-query";
import { requestSettlementReversal } from "../../../services/debts.client";

/** Requests a reversal and refreshes the settlement and notification projections. */
export function useRequestReversal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      removeMyTransaction
    }: {
      id: string;
      removeMyTransaction: boolean;
    }) => requestSettlementReversal(id, { removeMyTransaction }),
    onSuccess: async () => {
      await Promise.all(
        ["debts", "shared-expenses", "notifications"].map((key) =>
          client.invalidateQueries({ queryKey: [key] })
        )
      );
    }
  });
}
