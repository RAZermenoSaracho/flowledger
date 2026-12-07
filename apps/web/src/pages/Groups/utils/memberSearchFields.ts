import type { SearchFieldConfig } from "../../../utils/searchDomain";
import type { GroupMember } from "../../../types/groups.types";

/**
 * Group members arrive embedded in the already-fetched group, with no query endpoint of their
 * own, so the members `<SearchBar>` is evaluated client-side with `matchesWhere` against
 * {@link MemberSearchRow} (same approach as `Debts/utils/debtSearchFields.ts`).
 */

/** Flat, plain-object view of a `GroupMember`'s searchable/filterable fields. */
export type MemberSearchRow = {
  name: string;
  username: string;
  role: GroupMember["role"];
};

/** Flattens a `GroupMember` into the plain fields `memberSearchFields` filters on. */
export function toMemberSearchRow(member: GroupMember): MemberSearchRow {
  return {
    name: [member.user.nickname, member.user.displayName].filter(Boolean).join(" "),
    username: member.user.username,
    role: member.role
  };
}

/** `<SearchBar>` field config for the Members tab, evaluated client-side against {@link MemberSearchRow}. */
export const memberSearchFields: SearchFieldConfig[] = [
  { name: "search", label: "Search", type: "string", expandsToFields: ["name", "username"] },
  {
    name: "role",
    label: "Role",
    type: "enum",
    options: [
      { label: "Admin", value: "admin" },
      { label: "Member", value: "member" }
    ]
  }
];

/** Field the Members tab's quick-search box targets. */
export const MEMBER_DEFAULT_SEARCH_FIELD = "search";
