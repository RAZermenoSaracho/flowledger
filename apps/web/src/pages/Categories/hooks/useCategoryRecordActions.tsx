import { useState } from "react";
import { useRecordRequests } from "../../../hooks/useRecordRequests";
import type { Category, CategoryCardActions } from "../../../types/categories.types";
import { DeleteCategoryDialog } from "../components/DeleteCategoryDialog";

type CategoryRequest = { mutateAsync: (categoryId: string) => Promise<unknown> };

/**
 * Archive, restore and delete of category cards, personal or group: `actionsFor` gives a card's handlers,
 * `dialog` is the delete confirmation and must be rendered once outside any card, and `errorFor` is the server's
 * refusal of that category's last action (inside the dialog instead while it is open).
 */
export function useCategoryRecordActions({
  archive,
  restore,
  remove
}: {
  archive: CategoryRequest;
  restore: CategoryRequest;
  remove: CategoryRequest;
}) {
  const [deleting, setDeleting] = useState<Category | null>(null);
  const requests = useRecordRequests();

  function actionsFor(category: Category, onEdit?: () => void): CategoryCardActions {
    const busy = requests.isBusy(category.id);
    return {
      onEdit,
      onArchive: () => void requests.run(category.id, () => archive.mutateAsync(category.id)),
      onRestore: () => void requests.run(category.id, () => restore.mutateAsync(category.id)),
      onDelete: () => {
        requests.clearError(category.id);
        setDeleting(category);
      },
      archivePending: busy,
      restorePending: busy,
      deletePending: busy
    };
  }

  /** Runs a request from the dialog, then closes it unless it has moved on to another category. */
  async function runFromDialog(categoryId: string, request: CategoryRequest) {
    if (!(await requests.run(categoryId, () => request.mutateAsync(categoryId)))) return;
    setDeleting((current) => (current?.id === categoryId ? null : current));
  }

  const dialog = deleting ? (
    <DeleteCategoryDialog
      key={deleting.id}
      category={deleting}
      pending={requests.isBusy(deleting.id)}
      error={requests.errorOf(deleting.id)}
      gone={requests.statusOf(deleting.id) === 404}
      onConfirm={() => void runFromDialog(deleting.id, remove)}
      onArchive={deleting.isArchived ? undefined : () => void runFromDialog(deleting.id, archive)}
      onCancel={() => {
        requests.clearError(deleting.id);
        setDeleting(null);
      }}
    />
  ) : null;

  return {
    actionsFor,
    errorFor: (categoryId: string) =>
      deleting?.id === categoryId ? undefined : requests.errorOf(categoryId),
    dialog
  };
}
