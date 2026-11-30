import { useMutation, useQueryClient } from "@tanstack/react-query";
import { deleteSettlement } from "../../../services/debts.client";

/**
 * Mutation that deletes an applied settlement and refetches debts, notifications and shared expenses. Transactions are never
 * touched by the server, so the transaction caches are left alone.
 */
export function useDeleteSettlement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (settlementId: string) => deleteSettlement(settlementId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["debts"] }),
        queryClient.invalidateQueries({ queryKey: ["shared-expenses"] }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] })
      ]);
    }
  });
}
