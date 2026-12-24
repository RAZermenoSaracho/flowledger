import { OTHER_USERS_CATEGORY_RECORDS_MESSAGE, OTHER_USERS_GROUP_RECORDS_MESSAGE } from "@flowledger/shared";
import { useState } from "react";
import { ActionError } from "./ActionMenu";
import { ConfirmDialog } from "./ConfirmDialog";

const REFUSALS: string[] = [OTHER_USERS_GROUP_RECORDS_MESSAGE, OTHER_USERS_CATEGORY_RECORDS_MESSAGE];

/**
 * Typed-name confirmation shown before every account, group and category delete request: the consequences, the
 * archive alternative (only when `onArchive` is given) and the last refused request's `error`. Once the server
 * refuses because other users have records, deletion stays unavailable until the dialog is closed; give the
 * dialog a `key` per record so that never carries over to another one. `gone` means the record no longer
 * exists, which leaves only Cancel.
 */
export function DeleteRecordDialog({
  kind,
  name,
  consequences,
  pending,
  error,
  gone,
  onConfirm,
  onArchive,
  onCancel
}: {
  kind: "account" | "group" | "category";
  name: string;
  consequences: string[];
  pending?: boolean;
  error?: string;
  gone?: boolean;
  onConfirm: () => void;
  onArchive?: () => void;
  onCancel: () => void;
}) {
  const [refusal, setRefusal] = useState<string>();
  if (!refusal && error && REFUSALS.includes(error)) setRefusal(error);
  const deletable = !refusal && !gone;
  // The server's wording asks to archive, which an already archived record cannot do.
  const reason =
    refusal && !onArchive
      ? `Other users have records ${kind === "group" ? "in this group" : "using this category"}, so it cannot be deleted. It stays archived and nothing changed.`
      : refusal;

  return (
    <ConfirmDialog
      title={`Delete ${kind}?`}
      body={
        <div className="grid gap-2 [overflow-wrap:anywhere]">
          {deletable ? null : <p className="whitespace-pre-wrap font-semibold">{name}</p>}
          <p>Deleting this {kind} is permanent and cannot be undone.</p>
          <ul className="list-disc pl-5">
            {consequences.map((consequence) => (
              <li key={consequence}>{consequence}</li>
            ))}
          </ul>
          {gone ? null : (
            <p>
              {onArchive
                ? `Archiving instead hides the ${kind} and keeps everything.`
                : `This ${kind} is already archived.`}
            </p>
          )}
          <ActionError message={reason} />
          <ActionError message={error === refusal ? undefined : error} />
        </div>
      }
      confirmLabel={`Delete ${kind}`}
      requireText={name}
      pending={pending}
      secondaryAction={onArchive && !gone ? { label: "Archive instead", onClick: onArchive } : undefined}
      onConfirm={deletable ? onConfirm : undefined}
      onCancel={onCancel}
    />
  );
}
