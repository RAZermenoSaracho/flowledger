# Groups

Groups are the multi-user collaboration unit in FlowLedger. They replace the old "Household" concept — never introduce that term.

- A Group has one owner (`ownerUserId`) and any number of members (`GroupMember`).
- Groups own categories (`Category.groupId`). Group members can use these categories.
- Transactions can be scoped to a group (`Transaction.groupId`). Group transactions appear in group reports.
- Groups can be archived (soft delete).
- Group admin: Group admins (members with role `admin`) can update, archive, restore or delete the group and add members and categories. A group may have several admins; an admin sets any member's role (`PATCH /groups/:id/members/:userId`, MCP `update_group_member_role`), and the web Members tab matches the categories layout (title, count, green "+" Add member button that opens a username-search modal, and a client-side search by name, username or role) and shows one record card per member (role as subtitle) with a three-dot actions menu (Make admin / Make member, plus Remove member with confirmation for other members; admins of an active group only). Any member can choose Leave group in the group's actions menu (confirmation, then back to the Groups list); the last admin is refused with the server message. Each group card in the list carries the same menu as the group view (admins: Archive or Restore and Delete; every member: Leave group), with the same confirmations and errors; actions taken from a card keep the user on the list.
- Last admin: removing, demoting or leaving as the only remaining admin (including a sole member leaving) is refused with `409` (`LAST_GROUP_ADMIN_MESSAGE`); archive or delete the group instead. There is no automatic promotion, and a group is never deleted when its last member leaves. The admin count and the write share one Serializable transaction, so concurrent departures or demotions cannot leave the group without an admin.
- Delete guard: deleting a group or a group category returns 409 ("Other users have records in this group. Archive it instead." for a group, "Other users have records using this category. Archive it instead." for a category) while another user's transaction, imported transaction or settlement request references the group or category. The check and delete run in one Serializable transaction (a concurrent conflict is a 409 retry). Archive is the supported alternative on web, `/v1` and MCP; personal categories and the deleter's own references are unaffected.
- Delete and archive in the web app: accounts, groups and categories (personal and group) share one dialog on list cards and record views. It states the consequences (the transaction count covers only the viewer's own transactions, and is left out while unknown), requires the typed name and offers Archive instead unless the record is already archived. A delete guard refusal stays in the dialog, which then offers only Archive instead and Cancel. A failed delete refreshes the list behind the dialog, and a record that no longer exists leaves only Cancel. A refused archive or restore from a category card shows on the card. A pending settlement request whose sender deletes its category can no longer be approved (400); the recipient has to reject it before a new one can be sent.

## Group currency

A group has an optional currency (`Group.currency`), set by group admins on the General tab, `POST`/`PUT /groups` (and `/v1`) or MCP `create_group`/`update_group`. It starts unset, can be changed but not unset, and changing it converts or rewrites nothing. It is used for [group budgets](../transactions/categories.md#group-budgets), the Group summary, and reports filtered to exactly that group. Debts and settlements keep their own currencies.

## Membership rules
- Only group members can access group categories or create group-scoped transactions.
- The `getGroupMembership()` helper in `groups/services/read.service.ts` enforces this in transaction and category operations.

## Blocking

Caller-scoped blocks are idempotent. Blocking rejects the blocker's proposed shares from the blocked owner, suppresses that sender's notifications, prevents invitations, rejects Group member addition between the two users in either direction and hides both users from each other's search. Accepted obligations, payments, settlements and Group membership remain unchanged. Unblocking restores no rejected shares automatically.

## Related pages

- [Shared expenses](shared-expenses.md): participants, consent, ownership, edits, deletion and debt direction.
- [Debts and settlements](debts-and-settlements.md): debts, settlement requests, approval, rejection, direct settlement and batches.
- [Settlement hiding and reversal](settlement-hiding-and-reversal.md): hiding, reversing, and deleting shared expenses.
