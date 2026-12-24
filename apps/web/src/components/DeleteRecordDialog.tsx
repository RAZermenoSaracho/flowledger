import { OTHER_USERS_CATEGORY_RECORDS_MESSAGE, OTHER_USERS_GROUP_RECORDS_MESSAGE } from "@flowledger/shared";
import { useState } from "react";
import { ActionError } from "./ActionMenu";
import { ConfirmDialog } from "./ConfirmDialog";

const REFUSALS: string[] = [OTHER_USERS_GROUP_RECORDS_MESSAGE, OTHER_USERS_CATEGORY_RECORDS_MESSAGE];

/**
 * Typed-name confirmation shown before every account, group and category delete request: the consequences, the
 * archive alternative (only when `onArchive` is given) and the last refused request's `error`. Once the server
 * refuses because other users have records, deletion stays unavailable until the dialog is closed; give the
 * dialog a `key` per record so that never carries over to another one.
 */
export function DeleteRecordDialog({
  kind,
  name,
  consequences,
  pending,
  error,
  onConfirm,
  onArchive,
  onCancel
}: {
  kind: "account" | "group" | "category";
  name: string;
  consequences: string[];
  pending?: boolean;
  error?: string;
  onConfirm: () => void;
  onArchive?: () => void;
  onCancel: () => void;
}) {
  const [refusal, setRefusal] = useState<string>();
  if (!refusal && error && REFUSALS.includes(error)) setRefusal(error);

  return (
    <ConfirmDialog
      title={`Delete ${kind}?`}
      body={
        <div className="grid gap-2 [overflow-wrap:anywhere]">
          <p>Deleting this {kind} is permanent and cannot be undone.</p>
          <ul className="list-disc pl-5">
            {consequences.map((consequence) => (
              <li key={consequence}>{consequence}</li>
            ))}
          </ul>
          <p>
            {onArchive
              ? `Archiving instead hides the ${kind} and keeps everything.`
              : `This ${kind} is already archived.`}
          </p>
          <ActionError message={refusal} />
          <ActionError message={error === refusal ? undefined : error} />
        </div>
      }
      confirmLabel={`Delete ${kind}`}
      requireText={name}
      pending={pending}
      secondaryAction={onArchive ? { label: "Archive instead", onClick: onArchive } : undefined}
      onConfirm={refusal ? undefined : onConfirm}
      onCancel={onCancel}
    />
  );
}
