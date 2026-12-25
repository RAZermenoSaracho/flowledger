import { useQuery } from "@tanstack/react-query";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { routes } from "../../constants/routes";
import { useAuth } from "../../hooks/useAuth";
import { useIsMounted } from "../../hooks/useIsMounted";
import { useListView, useRememberListView } from "../../hooks/useListView";
import * as groupsClient from "../../services/groups.client";
import { GroupCreateCard } from "./components/GroupCreateCard";
import { GroupsListCard } from "./components/GroupsListCard";
import { useGroupManagement } from "./hooks/useGroupManagement";
import { useGroupRecordActions } from "./hooks/useGroupRecordActions";

/** Groups overview at `/groups`: a card grid with search, inline create (which opens the new group), and the legacy `?groupId=` redirect to `/groups/:id`. */
export function GroupsPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const isMounted = useIsMounted();
  const [searchParams] = useSearchParams();
  const legacyGroupId = searchParams.get("groupId");
  const view = useListView("groups");
  const groupQuery = view.query;
  useRememberListView("groups", { query: groupQuery });

  const groupsQuery = useQuery({
    queryKey: ["groups", groupQuery],
    queryFn: async () =>
      (
        await groupsClient.listGroups({
          where: groupQuery.where,
          sort: groupQuery.sort
        })
      ).groups
  });

  const management = useGroupManagement({
    selectedGroupId: null,
    onCreated: (groupId) => {
      if (isMounted()) navigate(routes.group(groupId));
    }
  });

  const recordActions = useGroupRecordActions({
    management,
    currentUserId: auth.user?.id
  });

  if (legacyGroupId) {
    return <Navigate replace to={routes.group(legacyGroupId)} />;
  }

  return (
    <div className="grid gap-6">
      <GroupCreateCard
        isCreateOpen={management.isCreateOpen}
        onClose={management.closeCreateForm}
        name={management.name}
        onNameChange={management.setName}
        description={management.description}
        onDescriptionChange={management.setDescription}
        onSubmit={management.submitCreate}
        isSaving={management.createGroup.isPending}
      />
      <GroupsListCard
        onQueryChange={view.setQuery}
        searchProps={view.searchProps}
        onAddGroup={() => management.setIsCreateOpen(true)}
        visibleGroups={groupsQuery.data ?? []}
        currentUserId={auth.user?.id}
        recordActions={recordActions}
        isLoading={groupsQuery.isLoading}
        error={groupsQuery.error ? "Could not load groups." : null}
      />
      {recordActions.dialog}
    </div>
  );
}
