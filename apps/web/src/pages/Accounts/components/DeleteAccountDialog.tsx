import { DeleteRecordDialog } from "../../../components/DeleteRecordDialog";

/**
 * The delete confirmation of an account, with the account's reference counts. Omit `onArchive` for an account
 * that is already archived. `error` shows a refused request.
 */
export function DeleteAccountDialog({
  accountName,
  transactionCount,
  holdingCount,
  ...dialog
}: {
  accountName: string;
  transactionCount: number;
  holdingCount: number;
  pending?: boolean;
  error?: string;
  onConfirm: () => void;
  onArchive?: () => void;
  onCancel: () => void;
}) {
  return (
    <DeleteRecordDialog
      kind="account"
      name={accountName}
      consequences={[
        `${transactionCount} ${transactionCount === 1 ? "transaction is" : "transactions are"} kept but lose their account link (a transfer loses that leg).`,
        `${holdingCount} ${holdingCount === 1 ? "holding is" : "holdings are"} deleted.`
      ]}
      {...dialog}
    />
  );
}
