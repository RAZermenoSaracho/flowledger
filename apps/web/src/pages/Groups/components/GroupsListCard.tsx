import { AddRecordButton } from "../../../components/AddRecordButton";
import { ListView } from "../../../components/ListView";
import { SearchBar, type SearchBarQuery } from "../../../components/SearchBar";
import {
  createConditionWithValue,
  createEmptyGroup
} from "../../../utils/searchDomain";
import type { Group } from "../../../types/groups.types";
import type { useGroupRecordActions } from "../hooks/useGroupRecordActions";
import { GroupCard } from "./GroupCard";
import {
  buildGroupSearchFields,
  GROUP_DEFAULT_SEARCH_FIELD,
  GROUP_SORTABLE_FIELDS
} from "../utils/groupSearchFields";

const groupSearchFields = buildGroupSearchFields();

// Archived groups are excluded by default — same default the old
// dedicated Active/Archived toggle had — but expressed as an ordinary,
// visible, removable FilterBuilder condition instead of hidden logic.
const initialGroupDomain = {
  ...createEmptyGroup("and"),
  children: [createConditionWithValue("isArchived", "=", "false")]
};

/** Search/sort card with the responsive grid of group cards; each card opens that group's detail view and carries its actions menu. */
export function GroupsListCard({
  onQueryChange,
  onAddGroup,
  visibleGroups,
  currentUserId,
  recordActions,
  isLoading,
  error
}: {
  onQueryChange: (query: SearchBarQuery) => void;
  onAddGroup: () => void;
  visibleGroups: Group[];
  currentUserId: string | undefined;
  recordActions: Pick<
    ReturnType<typeof useGroupRecordActions>,
    "actionsFor" | "errorFor"
  >;
  isLoading: boolean;
  error: string | null;
}) {
  return (
    <ListView
      title="Groups"
      actions={<AddRecordButton label="group" onClick={onAddGroup} />}
      toolbar={
        <SearchBar
          fields={groupSearchFields}
          sortableFields={GROUP_SORTABLE_FIELDS}
          defaultSearchField={GROUP_DEFAULT_SEARCH_FIELD}
          initialSort={{ field: "name", direction: "asc" }}
          initialDomain={initialGroupDomain}
          placeholder="Search groups"
          onQueryChange={onQueryChange}
        />
      }
      layout="grid"
      items={visibleGroups}
      rowKey={(group) => group.id}
      renderItem={(group) => (
        <GroupCard
          group={group}
          currentUserId={currentUserId}
          actions={recordActions.actionsFor(group)}
          error={recordActions.errorFor(group.id)}
        />
      )}
      isLoading={isLoading}
      error={error}
      emptyText="No groups found."
    />
  );
}
