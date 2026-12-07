import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "../../../components/Button";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { TextInput } from "../../../components/FormField";
import { ListView } from "../../../components/ListView";
import { ModalDialog } from "../../../components/ModalDialog";
import { SearchBar, type SearchBarQuery } from "../../../components/SearchBar";
import { matchesWhere } from "../../../utils/searchDomain";
import {
  MEMBER_DEFAULT_SEARCH_FIELD,
  memberSearchFields,
  toMemberSearchRow
} from "../utils/memberSearchFields";
import { RecordCard } from "../../../components/RecordCard";
import { formatPublicUser } from "../../../utils/publicUser";
import type { Group, GroupMember } from "../../../types/groups.types";
import type { useGroupManagement } from "../hooks/useGroupManagement";

/** `ListView` of `RecordCard` rows, one per group member, by public identity (never email) with the role as subtitle plus, for admins of an active group, a three-dot actions menu per row (Make admin, Make member, Remove member with confirmation) and a searchable list and, for admins, a "+" that opens an Add member modal (username search, adds on its own request). Leaving is a group-level action, so the viewer's own row never offers Remove member. */
export function GroupMembersSection({
  group,
  canManageActive,
  currentUserId,
  management
}: {
  group: Group;
  canManageActive: boolean;
  currentUserId?: string;
  management: ReturnType<typeof useGroupManagement>;
}) {
  const [removing, setRemoving] = useState<GroupMember | null>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [memberQuery, setMemberQuery] = useState<SearchBarQuery>({});
  const visibleMembers = useMemo(
    () => group.members.filter((member) => matchesWhere(toMemberSearchRow(member), memberQuery.where)),
    [group.members, memberQuery.where]
  );

  function closeAdd() {
    setIsAddOpen(false);
    management.setUserSearch("");
    management.addMember.reset();
  }

  return (
    <section className="grid gap-4">
      <ListView
        title="Members"
        actions={
          canManageActive ? (
            <button
              type="button"
              aria-label="Add member"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-pine text-white transition hover:bg-pine/90 focus:outline-none focus:ring-2 focus:ring-pine focus:ring-offset-2 dark:bg-emerald-700 dark:hover:bg-emerald-600 dark:focus:ring-offset-slate-950"
              onClick={() => setIsAddOpen(true)}
            >
              <Plus className="h-5 w-5" aria-hidden="true" />
            </button>
          ) : null
        }
        toolbar={
          <SearchBar
            fields={memberSearchFields}
            defaultSearchField={MEMBER_DEFAULT_SEARCH_FIELD}
            placeholder="Search members"
            onQueryChange={setMemberQuery}
          />
        }
        layout="grid"
        items={visibleMembers}
        total={group.members.length}
        rowKey={(member) => member.id}
        emptyText={group.members.length === 0 ? "No members." : "No members match your search."}
        renderItem={(member) => {
          const name = formatPublicUser(member.user);
          const canRemove = member.userId !== currentUserId;
          const changeRole = (role: "admin" | "member") => {
            management.removeMember.reset();
            management.setMemberRole.mutate({ userId: member.userId, role });
          };
          return (
            <RecordCard
              title={<p className="break-words font-medium">{name}</p>}
              subtitle={
                <p className="text-slate-500 dark:text-slate-400">
                  {member.role === "admin" ? "Admin" : "Member"}
                </p>
              }
              actionsLabel={`Actions for ${name}`}
              actionsDisplay="menu"
              actions={
                canManageActive
                  ? [
                      member.role === "admin"
                        ? {
                            key: "make-member",
                            label: "Make member",
                            disabled: management.setMemberRole.isPending,
                            onClick: () => changeRole("member")
                          }
                        : {
                            key: "make-admin",
                            label: "Make admin",
                            disabled: management.setMemberRole.isPending,
                            onClick: () => changeRole("admin")
                          },
                      ...(canRemove
                        ? [
                            {
                              key: "remove",
                              label: "Remove member",
                              variant: "danger" as const,
                              onClick: () => setRemoving(member)
                            }
                          ]
                        : [])
                    ]
                  : undefined
              }
            />
          );
        }}
      />
      {management.setMemberRole.error || management.removeMember.error ? (
        <p role="alert" className="break-words text-sm text-red-600 dark:text-red-400">
          {(management.setMemberRole.error ?? management.removeMember.error)?.message}
        </p>
      ) : null}
      {removing ? (
        <ConfirmDialog
          title={`Remove ${formatPublicUser(removing.user)} from ${group.name}?`}
          body="They lose access to the group and its categories."
          confirmLabel="Remove member"
          pending={management.removeMember.isPending}
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            management.setMemberRole.reset();
            management.removeMember.mutate(removing.userId, { onSettled: () => setRemoving(null) });
          }}
        />
      ) : null}
      {isAddOpen ? (
        <ModalDialog
          titleId="add-group-member-title"
          title="Add member"
          titleClassName="mb-4 text-lg font-semibold"
          onCancel={closeAdd}
        >
          <div className="grid gap-3">
            <TextInput
              label="Find app user"
              autoFocus
              value={management.userSearch}
              onChange={(event) => management.setUserSearch(event.target.value)}
              placeholder="Search by username or nickname"
            />
            {management.trimmedUserSearch.length > 0 && management.trimmedUserSearch.length < 3 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Type at least 3 characters to search.
              </p>
            ) : null}
            {management.trimmedUserSearch.length >= 3 ? (
              <div className="grid gap-2">
                {management.userSearchQuery.isFetching ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">Searching app users...</p>
                ) : (management.userSearchQuery.data ?? []).length > 0 ? (
                  (management.userSearchQuery.data ?? []).map((user) => (
                    <div
                      key={user.id}
                      className="flex flex-col justify-between gap-2 rounded-md border border-slate-200 p-2 text-sm dark:border-slate-800 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <p className="break-words font-medium">{formatPublicUser(user)}</p>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        className="w-full sm:w-auto"
                        disabled={management.addMember.isPending}
                        onClick={() =>
                          management.addMember.mutate(user.id, { onSuccess: () => setIsAddOpen(false) })
                        }
                      >
                        Add member
                      </Button>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400">No app users found.</p>
                )}
              </div>
            ) : null}
            {management.addMember.error ? (
              <p role="alert" className="break-words text-sm text-red-600 dark:text-red-400">
                {management.addMember.error.message}
              </p>
            ) : null}
            <div className="flex justify-end">
              <Button type="button" variant="secondary" onClick={closeAdd}>
                Cancel
              </Button>
            </div>
          </div>
        </ModalDialog>
      ) : null}
    </section>
  );
}
