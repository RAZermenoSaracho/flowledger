import { useMutation, useQueryClient } from "@tanstack/react-query";
import { deleteSharedExpense } from "../../../services/sharedExpenses.client";

/**
 * Mutation that deletes a shared expense the caller owns and refetches shared expenses, debts and notifications.
 * The server never deletes a transaction, so the transaction caches are left alone.
 */
export function useDeleteSharedExpense() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, confirm }: { id: string; confirm?: string }) => deleteSharedExpense(id, confirm),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["shared-expenses"] }),
        queryClient.invalidateQueries({ queryKey: ["debts"] }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] })
      ]);
    }
  });
}
