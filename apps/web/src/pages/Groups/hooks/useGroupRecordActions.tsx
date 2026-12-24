import { useState } from "react";
import { ActionError } from "../../../components/ActionMenu";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import type { RecordCardAction } from "../../../components/RecordCard";
import { useRecordRequests } from "../../../hooks/useRecordRequests";
import type { Group } from "../../../types/groups.types";
import { isGroupAdmin } from "../utils/groupRoles";
import type { useGroupManagement } from "./useGroupManagement";

/**
 * The record actions of groups, shared by the list cards and the group view: `actionsFor` gives the viewer's menu for
 * a group (admins: Archive or Restore, then Delete; every member: Leave group), `dialog` is the leave confirmation and
 * must be rendered once outside any card, and `errorFor` is the server's refusal of that group's last action
 * (while that group's leave dialog is open it shows inside the dialog instead). Groups are independent of each
 * other. Where the viewer goes afterwards is `management`'s `onLeave`.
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
  const requests = useRecordRequests();

  function actionsFor(group: Group): RecordCardAction[] {
    const actions: RecordCardAction[] = [];
    if (isGroupAdmin(group, currentUserId)) {
      const toggle = group.isArchived ? restoreGroup : archiveGroup;
      actions.push(
        {
          key: group.isArchived ? "restore" : "archive",
          label: group.isArchived ? "Restore" : "Archive",
          disabled: requests.isBusy(group.id),
          onClick: () => {
            void requests.run(group.id, () => toggle.mutateAsync(group.id));
          }
        },
        {
          key: "delete",
          label: "Delete",
          variant: "danger",
          disabled: requests.isBusy(group.id),
          onClick: () => {
            void requests.run(group.id, () =>
              management.confirmDeleteGroup(group)
            );
          }
        }
      );
    }
    actions.push({
      key: "leave",
      label: "Leave group",
      variant: "danger",
      disabled: requests.isBusy(group.id),
      onClick: () => {
        requests.clearError(group.id);
        setLeaving(group);
      }
    });
    return actions;
  }

  async function confirmLeave(groupId: string) {
    const left = await requests.run(groupId, () =>
      leaveGroup.mutateAsync({ groupId, userId: currentUserId! })
    );
    // Close only if the dialog has not moved on to another group.
    if (left) {
      setLeaving((current) => (current?.id === groupId ? null : current));
    }
  }

  const dialog = leaving ? (
    <ConfirmDialog
      title={`Leave ${leaving.name}?`}
      body={
        <>
          <p>You lose access to this group and its categories.</p>
          <ActionError message={requests.errorOf(leaving.id)} />
        </>
      }
      confirmLabel="Leave group"
      pending={requests.isBusy(leaving.id)}
      onCancel={() => {
        requests.clearError(leaving.id);
        setLeaving(null);
      }}
      onConfirm={() => void confirmLeave(leaving.id)}
    />
  ) : null;

  return {
    actionsFor,
    errorFor: (groupId: string) =>
      leaving?.id === groupId ? undefined : requests.errorOf(groupId),
    dialog
  };
}
