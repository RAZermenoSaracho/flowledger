import { useState } from "react";
import { ActionError } from "../../../components/ActionMenu";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import type { RecordCardAction } from "../../../components/RecordCard";
import type { Group } from "../../../types/groups.types";
import { isGroupAdmin } from "../utils/groupRoles";
import type { useGroupManagement } from "./useGroupManagement";

/**
 * The record actions of groups, shared by the list cards and the group view: `actionsFor` gives the viewer's menu for
 * a group (admins: Archive or Restore, then Delete; every member: Leave group), `dialog` is the leave confirmation and
 * must be rendered once outside any card, and `errorFor` is the server's refusal of that group's last archive,
 * restore or delete (a refused leave shows inside the dialog). Where the viewer goes afterwards is `management`'s
 * `onLeave`.
 */
export function useGroupRecordActions({
  management,
  currentUserId
}: {
  management: ReturnType<typeof useGroupManagement>;
  currentUserId: string | undefined;
}) {
  const { archiveGroup, restoreGroup, deleteGroup, leaveGroup } = management;
  const [leaving, setLeaving] = useState<Group | null>(null);
  const mutations = [archiveGroup, restoreGroup, deleteGroup];

  function reset() {
    for (const mutation of mutations) mutation.reset();
  }

  function actionsFor(group: Group): RecordCardAction[] {
    const actions: RecordCardAction[] = [];
    if (isGroupAdmin(group, currentUserId)) {
      const toggle = group.isArchived ? restoreGroup : archiveGroup;
      actions.push(
        {
          key: group.isArchived ? "restore" : "archive",
          label: group.isArchived ? "Restore" : "Archive",
          disabled: toggle.isPending && toggle.variables === group.id,
          onClick: () => {
            reset();
            toggle.mutate(group.id);
          }
        },
        {
          key: "delete",
          label: "Delete",
          variant: "danger",
          disabled: deleteGroup.isPending && deleteGroup.variables === group.id,
          onClick: () => {
            reset();
            // A refused delete stays in the mutation for `errorFor`; a resolved one was either done or already explained by the archive offer.
            management.confirmDeleteGroup(group).then(
              () => deleteGroup.reset(),
              () => undefined
            );
          }
        }
      );
    }
    actions.push({
      key: "leave",
      label: "Leave group",
      variant: "danger",
      onClick: () => setLeaving(group)
    });
    return actions;
  }

  function confirmLeave(groupId: string) {
    leaveGroup.mutateAsync({ groupId, userId: currentUserId! }).then(
      () => setLeaving(null),
      () => undefined
    );
  }

  const dialog = leaving ? (
    <ConfirmDialog
      title={`Leave ${leaving.name}?`}
      body={
        <>
          <p>You lose access to this group and its categories.</p>
          <ActionError message={leaveGroup.error?.message} />
        </>
      }
      confirmLabel="Leave group"
      pending={leaveGroup.isPending}
      onCancel={() => {
        leaveGroup.reset();
        setLeaving(null);
      }}
      onConfirm={() => confirmLeave(leaving.id)}
    />
  ) : null;

  return {
    actionsFor,
    errorFor: (groupId: string) =>
      mutations.find(
        (mutation) => mutation.variables === groupId && mutation.error
      )?.error?.message,
    dialog
  };
}
