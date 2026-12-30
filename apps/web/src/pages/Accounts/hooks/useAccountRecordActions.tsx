import { useState } from "react";
import type { RecordCardAction } from "../../../components/RecordCard";
import { useRecordRequests } from "../../../hooks/useRecordRequests";
import type { Account } from "../../../types/accounts.types";
import { DeleteAccountDialog } from "../components/DeleteAccountDialog";
import { useAccountActions } from "./useAccountActions";

/**
 * The record actions of accounts, shared by the list cards and the account view: `actionsFor` gives an account's
 * menu (Archive or Restore, then Delete), `dialog` is the delete confirmation and must be rendered once outside any
 * card, and `errorFor` is the server's refusal of that account's last action. While that account's dialog is open
 * the error shows inside it instead. Accounts are independent of each other. `onDeleted` runs after a delete succeeds.
 */
export function useAccountRecordActions({
  onDeleted
}: { onDeleted?: () => void } = {}) {
  const { archiveAccount, restoreAccount, deleteAccount } = useAccountActions();
  const [deleting, setDeleting] = useState<Account | null>(null);
  const requests = useRecordRequests();

  function actionsFor(account: Account): RecordCardAction[] {
    const toggle = account.isArchived ? restoreAccount : archiveAccount;
    return [
      {
        key: account.isArchived ? "restore" : "archive",
        label: account.isArchived ? "Restore" : "Archive",
        disabled: requests.isBusy(account.id),
        onClick: () => {
          void requests.run(account.id, () => toggle.mutateAsync(account.id));
        }
      },
      {
        key: "delete",
        label: "Delete",
        variant: "danger",
        disabled: requests.isBusy(account.id),
        onClick: () => {
          requests.clearError(account.id);
          setDeleting(account);
        }
      }
    ];
  }

  /** Runs a request from the dialog, then closes it unless it has moved on to another account. */
  async function runFromDialog(
    accountId: string,
    request: () => Promise<unknown>,
    onSuccess?: () => void
  ) {
    if (!(await requests.run(accountId, request))) return;
    setDeleting((current) => (current?.id === accountId ? null : current));
    onSuccess?.();
  }

  const dialog = deleting ? (
    <DeleteAccountDialog
      key={deleting.id}
      accountName={deleting.name}
      isCreditCard={deleting.type === "credit_card"}
      transactionCount={deleting.transactionCount ?? 0}
      holdingCount={deleting.holdingsValuation?.holdingCount ?? 0}
      pending={requests.isBusy(deleting.id)}
      error={requests.errorOf(deleting.id)}
      gone={requests.statusOf(deleting.id) === 404}
      onConfirm={() =>
        void runFromDialog(
          deleting.id,
          () => deleteAccount.mutateAsync(deleting.id),
          onDeleted
        )
      }
      onArchive={
        deleting.isArchived
          ? undefined
          : () =>
              void runFromDialog(deleting.id, () =>
                archiveAccount.mutateAsync(deleting.id)
              )
      }
      onCancel={() => {
        requests.clearError(deleting.id);
        setDeleting(null);
      }}
    />
  ) : null;

  return {
    actionsFor,
    errorFor: (accountId: string) =>
      deleting?.id === accountId ? undefined : requests.errorOf(accountId),
    dialog
  };
}
