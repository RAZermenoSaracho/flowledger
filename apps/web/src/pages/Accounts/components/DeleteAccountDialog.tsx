import { ConfirmDialog } from "../../../components/ConfirmDialog";

/**
 * Typed-name confirmation for deleting an account that transactions or holdings still reference. States the
 * consequences with the server-reported counts and offers archiving as the safer alternative.
 */
export function DeleteAccountDialog({
  accountName,
  transactionCount,
  holdingCount,
  pending,
  onConfirm,
  onArchive,
  onCancel
}: {
  accountName: string;
  transactionCount: number;
  holdingCount: number;
  pending?: boolean;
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
