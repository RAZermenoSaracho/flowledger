import { useMutation, useQueryClient } from "@tanstack/react-query";
import { withdrawSettlement } from "../../../services/debts.client";

/** Withdraws a pending request and refreshes debts and notifications, also after a failure so a request resolved meanwhile leaves the list. */
export function useWithdrawSettlement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (settlementId: string) => withdrawSettlement(settlementId),
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["debts"] }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] })
      ]);
    }
  });
}
