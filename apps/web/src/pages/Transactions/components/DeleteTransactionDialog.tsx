import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { ConsequenceList } from "../../../components/ConsequenceList";
import type { Confirmation } from "../../../utils/confirmation";

/**
 * Confirmation modal for deleting a transaction. When the delete affects other people the server answers with
 * `confirmation`: the dialog then lists what changes and offers cancelling the shares (default) or `onKeep`, which only
 * removes the caller's record. `error` is announced inside the dialog, so a rejected delete is seen wherever the row is.
 */
export function DeleteTransactionDialog({
  pending,
  error,
  confirmation,
  onConfirm,
  onKeep,
  onCancel
}: {
  pending?: boolean;
  error?: string;
  confirmation?: Confirmation | null;
  onConfirm: () => void;
  onKeep?: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      title="Delete transaction?"
      body={
        <>
          {confirmation ? (
            <>
              <p>Other people are affected. Deleting and cancelling the shares changes this:</p>
              <ConsequenceList consequences={confirmation.consequences} />
              <p className="mt-2">
                "Only remove my record" leaves every share, debt and payment as it is. Either way the deleted transaction cannot be restored.
              </p>
            </>
          ) : (
            "This transaction will be permanently deleted and cannot be restored. If it is shared, you will see what changes for others before anything is deleted."
          )}
          {/* Always mounted: screen readers announce changes to an existing live region more reliably than a new one. */}
          <div role="alert">
            {error && !confirmation ? <p className="mt-3 font-semibold text-red-700 dark:text-red-300">{error}</p> : null}
          </div>
        </>
      }
      confirmLabel={confirmation ? "Delete and cancel shares" : "Delete transaction"}
      secondaryAction={confirmation && onKeep ? { label: "Only remove my record", onClick: onKeep } : undefined}
      focusCancel={Boolean(confirmation)}
      pending={pending}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
