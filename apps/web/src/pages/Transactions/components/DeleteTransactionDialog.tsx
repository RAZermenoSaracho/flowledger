import { ConfirmDialog } from "../../../components/ConfirmDialog";

/**
 * Confirmation modal for deleting a transaction; states that linked shared records are preserved.
 * `error` is announced inside the dialog, so a rejected delete is seen wherever the row is.
 */
export function DeleteTransactionDialog({
  pending,
  error,
  onConfirm,
  onCancel
}: {
  pending?: boolean;
  error?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      title="Delete transaction?"
      body={
        <>
          This transaction will be permanently deleted. Related shared expenses, participants, debts, and settlements will be preserved, but may no longer have a link to the original transaction.
          {/* Always mounted: screen readers announce changes to an existing live region more reliably than a new one. */}
          <div role="alert">
            {error ? <p className="mt-3 font-semibold text-red-700 dark:text-red-300">{error}</p> : null}
          </div>
        </>
      }
      confirmLabel="Delete transaction"
      pending={pending}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
