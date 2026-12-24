import { ActionError } from "../../../components/ActionMenu";
import { ConfirmDialog } from "../../../components/ConfirmDialog";

/**
 * Typed-name confirmation shown before every account delete request. States the consequences with the
 * account's reference counts and offers archiving as the safer alternative. `error` shows a refused request.
 */
export function DeleteAccountDialog({
  accountName,
  transactionCount,
  holdingCount,
  pending,
  error,
  onConfirm,
  onArchive,
  onCancel
}: {
  accountName: string;
  transactionCount: number;
  holdingCount: number;
  pending?: boolean;
  error?: string;
  onConfirm: () => void;
  onArchive: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      title="Delete account?"
      body={
        <div className="grid gap-2 break-words">
          <p>Deleting this account is permanent and cannot be undone.</p>
          <ul className="list-disc pl-5">
            <li>
              {transactionCount} {transactionCount === 1 ? "transaction is" : "transactions are"} kept but lose their
              account link (a transfer loses that leg).
            </li>
            <li>
              {holdingCount} {holdingCount === 1 ? "holding is" : "holdings are"} deleted.
            </li>
          </ul>
          <p>Archiving instead hides the account and keeps everything.</p>
          <ActionError message={error} />
        </div>
      }
      confirmLabel="Delete account"
      requireText={accountName}
      pending={pending}
      secondaryAction={{ label: "Archive instead", onClick: onArchive }}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
