import { useMutation, useQueryClient } from "@tanstack/react-query";
import { hideSettlement } from "../../../services/debts.client";

/** Hides a settlement and refreshes debt history, shared expenses and notifications; ledger entries are unchanged. */
export function useHideSettlement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (settlementId: string) => hideSettlement(settlementId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["debts"] }),
        queryClient.invalidateQueries({ queryKey: ["shared-expenses"] }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] })
      ]);
    }
  });
}
