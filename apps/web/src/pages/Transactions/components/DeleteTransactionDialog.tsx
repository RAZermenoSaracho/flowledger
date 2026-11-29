import { ConfirmRevokeDialog } from "../../Profile/components/ConfirmRevokeDialog";

/** Confirmation modal for deleting a transaction; states that linked shared records are preserved. */
export function DeleteTransactionDialog({
  pending,
  onConfirm,
  onCancel
}: {
  pending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmRevokeDialog
      title="Delete transaction?"
      body="This transaction will be permanently deleted. Related shared expenses, participants, debts, and settlements will be preserved, but may no longer have a link to the original transaction."
      confirmLabel="Delete transaction"
      pending={pending}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
