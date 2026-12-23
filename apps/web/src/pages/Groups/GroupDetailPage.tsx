import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ActionMenuItem } from "../../components/ActionMenu";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Card } from "../../components/Card";
import { RelatedTransactionsList } from "../Transactions/components/RelatedTransactionsList";
import { FormView } from "../../components/FormView";
import { RecordPager } from "../../components/FormView/RecordPager";
import { recordBackState } from "../../utils/recordPager";
import { discardState } from "../../utils/discardState";
import type { FormViewTab } from "../../types/common.types";
import { routes } from "../../constants/routes";
import { useAuth } from "../../hooks/useAuth";
import * as groupsClient from "../../services/groups.client";
import { GroupCategoriesSection } from "./components/GroupCategoriesSection";
import { GroupHeader } from "./components/GroupHeader";
import { GroupMembersSection } from "./components/GroupMembersSection";
import { GroupSummarySection } from "./components/GroupSummarySection";
import { useGroupCategoryManagement } from "./hooks/useGroupCategoryManagement";
import { useGroupForm } from "./hooks/useGroupForm";
import { useGroupManagement } from "./hooks/useGroupManagement";

/** Group Form View at `/groups/:id`: tabs General (name/description, summary), Members, Categories and Transactions; members and categories lists save immediately. Non-member, unknown or malformed ids all show the same not-found state. */
export function GroupDetailPage() {
  const { id = "" } = useParams();
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const recordPager = { id, path: routes.group };

  const [isLeaving, setIsLeaving] = useState(false);

  const groupQuery = useQuery({
    queryKey: ["groups", id],
    retry: false,
    queryFn: async () => (await groupsClient.getGroup(id)).group
  });
  const group = groupQuery.data ?? null;

  const draft = useGroupForm(group);
  const management = useGroupManagement({
    selectedGroupId: id,
    onLeave: () => navigate(routes.groups, { state: discardState(location.pathname, recordBackState(location.state)) })
  });
  const categoryManagement = useGroupCategoryManagement({
    selectedGroupId: id,
    refreshSelectedGroup: management.refreshSelectedGroup
  });

  if (groupQuery.isLoading) {
    return <Card>Loading...</Card>;
  }
  if (!group) {
    return (
      <Card>
        <h1 className="text-xl font-semibold">Group not found</h1>
        <Link to={routes.groups} className="text-pine underline">
          Back to groups
        </Link>
        <RecordPager config={recordPager} />
      </Card>
    );
  }

  const canManage = group.members.some(
    (member) => member.userId === auth.user?.id && member.role === "admin"
  );
  const canManageActive = canManage && !group.isArchived;

  const tabs: FormViewTab[] = [
    {
      id: "general",
      label: "General",
      content: (
        <div className="grid gap-8">
          <GroupHeader group={group} draft={draft} canEdit={canManageActive} />
          <GroupSummarySection
            summary={
              group.summary ?? { totalIncome: 0, totalExpenses: 0, balance: 0 }
            }
            currency={auth.user?.preferredCurrency || "USD"}
          />
        </div>
      )
    },
    {
      id: "members",
      label: "Members",
      content: (
        <GroupMembersSection
          group={group}
          canManageActive={canManageActive}
          currentUserId={auth.user?.id}
          management={management}
        />
      )
    },
    {
      id: "categories",
      label: "Categories",
      content: (
        <GroupCategoriesSection
          groupId={group.id}
          canManageActive={canManageActive}
          categoryManagement={categoryManagement}
        />
      )
    },
    {
      id: "transactions",
      label: "Transactions",
      content: (
        <RelatedTransactionsList
          key={group.id}
          scope={{ field: "groupId", value: group.id }}
          emptyText="No transactions for this group yet."
        />
      )
    }
  ];

  return (
    <Card className="min-w-0 lg:p-6">
      <FormView
        title={group.name}
        subtitle={`${canManage ? "Admin" : "Member"}${group.isArchived ? " · Archived" : ""}`}
        draft={draft}
        tabs={tabs}
        backLink={{ to: routes.groups, label: "Back to groups" }}
        recordPager={recordPager}
        actions={
          <>
            {canManage ? (
              <>
                {group.isArchived ? (
                  <ActionMenuItem
                    disabled={management.restoreGroup.isPending}
                    onClick={() => management.restoreGroup.mutate(group.id)}
                  >
                    Restore
                  </ActionMenuItem>
                ) : (
                  <ActionMenuItem
                    disabled={management.archiveGroup.isPending}
                    onClick={() => management.archiveGroup.mutate(group.id)}
                  >
                    Archive
                  </ActionMenuItem>
                )}
                <ActionMenuItem
                  variant="danger"
                  disabled={management.deleteGroup.isPending}
                  onClick={() => management.confirmDeleteGroup(group)}
                >
                  Delete
                </ActionMenuItem>
              </>
            ) : null}
            <ActionMenuItem variant="danger" onClick={() => setIsLeaving(true)}>
              Leave group
            </ActionMenuItem>
          </>
        }
      >
      </FormView>
      {isLeaving ? (
        <ConfirmDialog
          title={`Leave ${group.name}?`}
          body={
            <>
              <p>You lose access to this group and its categories.</p>
              {management.leaveGroup.error ? (
                <p role="alert" className="mt-2 break-words text-red-600 dark:text-red-400">
                  {management.leaveGroup.error.message}
                </p>
              ) : null}
            </>
          }
          confirmLabel="Leave group"
          pending={management.leaveGroup.isPending}
          onCancel={() => {
            management.leaveGroup.reset();
            setIsLeaving(false);
          }}
          onConfirm={() => management.leaveGroup.mutate(auth.user!.id)}
        />
      ) : null}
    </Card>
  );
}
