import { DeleteRecordDialog } from "../../../components/DeleteRecordDialog";
import { useOwnTransactionCount } from "../../../hooks/useOwnTransactionCount";
import type { Category } from "../../../types/categories.types";

/** The delete confirmation of a personal or group category. Omit `onArchive` for an already archived one. */
export function DeleteCategoryDialog({
  category,
  ...dialog
}: {
  category: Category;
  pending?: boolean;
  error?: string;
  gone?: boolean;
  onConfirm: () => void;
  onArchive?: () => void;
  onCancel: () => void;
}) {
  const transactions = useOwnTransactionCount({
    or: [
      { field: "categoryId", op: "=", value: category.id },
      { field: "expenseOffsetCategoryId", op: "=", value: category.id }
    ]
  });
  const kept = category.groupId ? "this category (they stay in the group)" : "this category";

  return (
    <DeleteRecordDialog
      kind="category"
      name={category.name}
      consequences={[
        ...(category.groupId ? ["It is removed for every member of the group."] : []),
        transactions === undefined
          ? `Your transactions that use it are kept but lose ${kept}.`
          : transactions === 1
            ? `1 of your transactions is kept but loses ${category.groupId ? "this category (it stays in the group)" : kept}.`
            : `${transactions} of your transactions are kept but lose ${kept}.`,
        "Imported transactions lose this category if it was chosen for them.",
        // A sender's settlement request can only use an expense category.
        ...(category.type === "expense"
          ? ["A pending settlement request you sent with it can no longer be approved; the recipient has to reject it before you can send a new one."]
          : []),
        "Notification models that use it need a new choice."
      ]}
      {...dialog}
    />
  );
}
