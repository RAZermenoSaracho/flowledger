import { ActionError } from "../../../components/ActionMenu";
import {
  RecordCard,
  type RecordCardAction
} from "../../../components/RecordCard";
import { routes } from "../../../constants/routes";
import type { Group } from "../../../types/groups.types";
import { isGroupAdmin } from "../utils/groupRoles";

/** Overview card for one group: name, description, member/category counts, the viewer's role and an Archived badge; links to the group's detail view and carries its actions menu and the last refused action. */
export function GroupCard({
  group,
  linkState,
  currentUserId,
  actions,
  error
}: {
  group: Group;
  /** Router state for the record pager of the originating list. */
  linkState?: unknown;
  currentUserId: string | undefined;
  actions?: RecordCardAction[];
  error?: string;
}) {
  return (
    <RecordCard
      id={`group-${group.id}`}
      to={routes.group(group.id)}
      linkState={linkState}
      className="min-w-0 p-4"
      actions={actions}
      actionsLabel={`Actions for ${group.name}`}
      actionsDisplay="menu"
      title={
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="min-w-0 break-words text-base font-semibold">
            {group.name}
          </span>
          {group.isArchived ? (
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Archived
            </span>
          ) : null}
        </span>
      }
      subtitle={
        <>
          {group.description ? (
            <p className="mt-1 line-clamp-2 break-words text-sm text-slate-500 dark:text-slate-400">
              {group.description}
            </p>
          ) : null}
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
            {group.members.length} members · {group.categories.length}{" "}
            categories ·{" "}
            {isGroupAdmin(group, currentUserId) ? "Admin" : "Member"}
          </p>
        </>
      }
    >
      <ActionError message={error && `${group.name}: ${error}`} />
    </RecordCard>
  );
}
