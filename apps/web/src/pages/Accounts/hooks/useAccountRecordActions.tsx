import { useState } from "react";
import type { RecordCardAction } from "../../../components/RecordCard";
import type { Account } from "../../../types/accounts.types";
import { DeleteAccountDialog } from "../components/DeleteAccountDialog";
import { useAccountActions } from "./useAccountActions";

/**
 * The record actions of accounts, shared by the list cards and the account view: `actionsFor` gives an account's
 * menu (Archive or Restore, then Delete), `dialog` is the delete confirmation and must be rendered once outside any
 * card, and `errorFor` is the server's refusal of that account's last action. While the dialog is open the error
 * shows inside it instead. `onDeleted` runs after a delete succeeds.
 */
export function useAccountRecordActions({
  onDeleted
}: { onDeleted?: () => void } = {}) {
  const { archiveAccount, restoreAccount, deleteAccount } = useAccountActions();
  const [deleting, setDeleting] = useState<Account | null>(null);
  const mutations = [archiveAccount, restoreAccount, deleteAccount];

  function reset() {
    for (const mutation of mutations) mutation.reset();
  }

  function failureOf(accountId: string) {
    return mutations.find(
      (mutation) => mutation.variables === accountId && mutation.error
    )?.error?.message;
  }

  function actionsFor(account: Account): RecordCardAction[] {
    const toggle = account.isArchived ? restoreAccount : archiveAccount;
    return [
      {
        key: account.isArchived ? "restore" : "archive",
        label: account.isArchived ? "Restore" : "Archive",
        disabled: toggle.isPending && toggle.variables === account.id,
        onClick: () => {
          reset();
          toggle.mutate(account.id);
        }
      },
      {
        key: "delete",
        label: "Delete",
        variant: "danger",
        disabled:
          deleteAccount.isPending && deleteAccount.variables === account.id,
        onClick: () => {
          reset();
          setDeleting(account);
        }
      }
    ];
  }

  // A refused request is already held by its mutation, so the rejection itself is dropped.
  function confirmDelete(accountId: string) {
    deleteAccount.mutateAsync(accountId).then(
      () => {
        setDeleting(null);
        onDeleted?.();
      },
      () => undefined
    );
  }

  function archiveInstead(accountId: string) {
    archiveAccount.mutateAsync(accountId).then(
      () => setDeleting(null),
      () => undefined
    );
  }

  const dialog = deleting ? (
    <DeleteAccountDialog
      accountName={deleting.name}
      transactionCount={deleting.transactionCount ?? 0}
      holdingCount={deleting.holdingsValuation?.holdingCount ?? 0}
      pending={deleteAccount.isPending || archiveAccount.isPending}
      error={failureOf(deleting.id)}
      onConfirm={() => confirmDelete(deleting.id)}
      onArchive={() => archiveInstead(deleting.id)}
      onCancel={() => {
        reset();
        setDeleting(null);
      }}
    />
  ) : null;

  return {
    actionsFor,
    errorFor: (accountId: string) =>
      deleting?.id === accountId ? undefined : failureOf(accountId),
    dialog
  };
}
