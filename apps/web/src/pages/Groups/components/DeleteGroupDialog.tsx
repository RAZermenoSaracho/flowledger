import { useQuery } from "@tanstack/react-query";
import { DeleteRecordDialog } from "../../../components/DeleteRecordDialog";
import { useOwnTransactionCount } from "../../../hooks/useOwnTransactionCount";
import { listCategories } from "../../../services/categories.client";
import type { Group } from "../../../types/groups.types";

/** The delete confirmation of a group. Omit `onArchive` for a group that is already archived. */
export function DeleteGroupDialog({
  group,
  ...dialog
}: {
  group: Group;
  pending?: boolean;
  error?: string;
  gone?: boolean;
  onConfirm: () => void;
  onArchive?: () => void;
  onCancel: () => void;
}) {
  const transactions = useOwnTransactionCount({ field: "groupId", op: "=", value: group.id });
  // The group's own `categories` leave the archived ones out, so they cannot be counted from it.
  const categories = useQuery({
    queryKey: ["delete-impact", "categories", group.id],
    gcTime: 0,
    queryFn: async () => (await listCategories({ groupId: group.id })).categories
  }).data;
  // A sender's settlement request can only use an expense category.
  const expenses = categories?.some((category) => category.type === "expense") ?? true;
  const members = group.members.length;

  return (
    <DeleteRecordDialog
      kind="group"
      name={group.name}
      consequences={[
        members === 1
          ? "1 member (you) loses access to the group."
          : `${members} members (including you) lose access to the group.`,
        categories === undefined
          ? "The group's categories are deleted."
          : `${categories.length} group ${categories.length === 1 ? "category is" : "categories are"} deleted.`,
        transactions === undefined
          ? "Your transactions in this group are kept but lose their group and group category."
          : transactions === 1
            ? "1 of your transactions is kept but loses its group and group category."
            : `${transactions} of your transactions are kept but lose their group and group category.`,
        "Imported transactions lose any of the group's categories chosen for them.",
        "Shared expenses, debts and settlements are kept, no longer linked to the group.",
        ...(expenses
          ? ["A pending settlement request you sent with one of them can no longer be approved; the recipient has to reject it before you can send a new one."]
          : []),
        "Notification models that use the group or its categories need a new choice."
      ]}
      {...dialog}
    />
  );
}
