import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useIsMounted } from "../../hooks/useIsMounted";
import { ActionError, actionMenuItems } from "../../components/ActionMenu";
import { Card } from "../../components/Card";
import { RelatedTransactionsList } from "../Transactions/components/RelatedTransactionsList";
import { FormView } from "../../components/FormView";
import { RecordPager } from "../../components/FormView/RecordPager";
import { discardState } from "../../utils/discardState";
import { removedRecordBackState } from "../../hooks/useKeepListFocus";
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
import { useGroupRecordActions } from "./hooks/useGroupRecordActions";
import { isGroupAdmin } from "./utils/groupRoles";

/** Group Form View at `/groups/:id`: tabs General (name/description, summary), Members, Categories and Transactions; members and categories lists save immediately. Non-member, unknown or malformed ids all show the same not-found state. */
export function GroupDetailPage() {
  const { id = "" } = useParams();
  const auth = useAuth();
  const navigate = useNavigate();
  const isMounted = useIsMounted();
  const location = useLocation();
  const recordPager = { id, path: routes.group };

  const groupQuery = useQuery({
    queryKey: ["groups", id],
    retry: false,
    queryFn: async () => (await groupsClient.getGroup(id)).group
  });
  const group = groupQuery.data ?? null;

  const draft = useGroupForm(group);
  const [categoryDirty, setCategoryDirty] = useState({ edit: false, create: false });
  const management = useGroupManagement({
    selectedGroupId: id,
    onLeave: (removed) => {
      if (isMounted()) navigate(routes.groups, { replace: removed, state: discardState(location.pathname, removedRecordBackState(id, location.state)) });
    }
  });
  const recordActions = useGroupRecordActions({
    management,
    currentUserId: auth.user?.id
  });
  const categoryManagement = useGroupCategoryManagement({
    selectedGroupId: id,
    refreshSelectedGroup: management.refreshSelectedGroup
  });

  // The section reports only while its tab is shown, so a form closed since then no longer counts.
  const unsavedEdit = categoryDirty.edit && categoryManagement.editingCategoryId !== null;
  const unsavedCreate = categoryDirty.create && categoryManagement.isCreateOpen;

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

  const canManage = isGroupAdmin(group, auth.user?.id);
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
            currency={group.summary?.currency ?? group.currency ?? auth.user?.preferredCurrency ?? "USD"}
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
          onDirtyChange={setCategoryDirty}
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
        unsaved={{
          dirty: unsavedEdit || unsavedCreate,
          saving:
            (!unsavedEdit || categoryManagement.updateCategory.isPending) &&
            (!unsavedCreate || categoryManagement.addCategory.isPending)
        }}
        actions={actionMenuItems(recordActions.actionsFor(group))}
      />
      <ActionError message={recordActions.errorFor(group.id)} />
      {recordActions.dialog}
    </Card>
  );
}
