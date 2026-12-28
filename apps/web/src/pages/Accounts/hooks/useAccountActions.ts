import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as accountsClient from "../../../services/accounts.client";

/** Immediate archive, restore and delete mutations for any account (the variables are its id), each invalidating the affected queries. Delete is sent confirmed, so callers must confirm first. */
export function useAccountActions() {
  const queryClient = useQueryClient();

  const archiveAccount = useMutation({
    mutationFn: (accountId: string) => accountsClient.archiveAccount(accountId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["accounts"] })
  });

  const restoreAccount = useMutation({
    mutationFn: (accountId: string) => accountsClient.restoreAccount(accountId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["accounts"] })
  });

  const deleteAccount = useMutation({
    mutationFn: (accountId: string) =>
      accountsClient.deleteAccount(accountId, true),
    onError: () => void queryClient.invalidateQueries({ queryKey: ["accounts"] }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["accounts"] });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
    }
  });

  return { archiveAccount, restoreAccount, deleteAccount };
}
