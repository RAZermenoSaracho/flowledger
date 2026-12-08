# mcp-group-tools Specification

## Purpose
Expose the authenticated user's group operations (groups, members, group categories, shared expenses and settlement requests) as MCP tools that reuse the existing group services, enforce read/write scopes and group membership rules, and flag cross-user and destructive effects.

## Requirements

### Requirement: Group tool set
The MCP server SHALL register for every credential: `list_groups`, `list_shared_expenses`, `search_users`, `list_blocked_users`, `list_settlement_reversals` and `preview_settlement_approval` (all `readOnlyHint: true`; an optional `id` returns that one record, with members for a group); and only for credentials holding `write`: `create_group`, `update_group`, `set_group_archived`, `remove_group_member`, `create_shared_expense`, `update_shared_expense`, `request_settlement`, `request_settlements_batch`, `approve_settlement`, `approve_settlements_batch`, `reject_settlement`, `settle_debt_directly`, `add_group_member`, `create_group_category`, `accept_shared_expense`, `reject_shared_expense`, `block_user`, `unblock_user`, `delete_settlement` (hides it for the caller), `delete_shared_expense`, `request_settlement_reversal`, `approve_settlement_reversal`, `reject_settlement_reversal`, `cancel_settlement_reversal`. No MCP tool SHALL delete a group, accept a user id to act as, or act as the counterparty. Descriptions of tools that notify, change access or create or remove ledger entries SHALL say so and tell the assistant to confirm with the user first. `remove_group_member`, `delete_settlement`, `delete_shared_expense`, `settle_debt_directly`, `approve_settlement`, `approve_settlements_batch` and `approve_settlement_reversal` SHALL carry `destructiveHint: true`; the `delete_settlement` description SHALL state that it only hides the settlement for the caller.

#### Scenario: Read credential
- **WHEN** a read-only credential lists tools
- **THEN** the read tools above are present and none of the write tools

#### Scenario: Write credential parity
- **WHEN** a write credential lists tools
- **THEN** every tool above is present, and calling an approve or cancel tool as the wrong party returns not found

#### Scenario: Forbidden operations absent
- **WHEN** a write credential lists tools
- **THEN** no group-delete tool and no tool taking an acting user id exists

#### Scenario: Delete tools
- **WHEN** a write credential lists tools
- **THEN** `delete_settlement` and `delete_shared_expense` are present with `destructiveHint: true`, and calling them behaves like the REST routes (`delete_settlement` hides the settlement for the caller only, `delete_shared_expense` is owner-only, otherwise not found)

### Requirement: Read credentials cannot mutate
A mutating group tool called with a credential lacking `write` SHALL be refused and change nothing.

#### Scenario: Read key calls request_settlement
- **WHEN** a read-only credential calls `request_settlement`
- **THEN** it is refused and no settlement request or notification is created

### Requirement: Group authorization comes from the services
Group tools SHALL act only as the credential's user. A non-member SHALL be unable to read a group, and a non-admin SHALL be unable to update, archive or restore it, each with a not-found result indistinguishable from a missing id.

#### Scenario: Non-member read
- **WHEN** a credential's user is not a member of the group
- **THEN** `list_groups` with that `id` returns not found

#### Scenario: Non-admin update
- **WHEN** a member who is not an admin calls `update_group` or `set_group_archived`
- **THEN** the result is not found and the group is unchanged

#### Scenario: Admin archive
- **WHEN** an admin archives then restores a group
- **THEN** both succeed and the group is active again

### Requirement: Member removal
`remove_group_member` SHALL allow a member to remove themself and an admin to remove any member, and SHALL refuse everyone else.

#### Scenario: Self-leave
- **WHEN** a member calls `remove_group_member` for their own user id
- **THEN** their membership is removed and their access to group categories is revoked

#### Scenario: Non-admin removes another
- **WHEN** a non-admin member removes another member
- **THEN** the result is not found and the membership remains

### Requirement: Shared expense creation
`create_shared_expense` SHALL require a transaction owned by the user, SHALL accept any existing app user who is not blocked plus manual participants on group and non-group transactions, SHALL reject participants that include the owner, and SHALL reject shares that exceed the transaction amount. App-user participants SHALL be created `proposed`.

#### Scenario: Non-group transaction
- **WHEN** the transaction has no group and participants are valid
- **THEN** it is created and the participants are notified

#### Scenario: Non-member participant
- **WHEN** a participant user id is not a member of the transaction's group
- **THEN** it is created as a proposal

#### Scenario: Blocked participant
- **WHEN** a participant has blocked the owner
- **THEN** the call fails with "This user can't be invited." and nothing is created

#### Scenario: Foreign transaction
- **WHEN** the transaction belongs to another user
- **THEN** the result is not found

#### Scenario: Valid creation
- **WHEN** an owner creates a shared expense with valid participants
- **THEN** it is created and the participants are notified

### Requirement: Settlement requests
`request_settlement` SHALL be callable only by the debtor of the debt, for an outstanding amount, with at most one pending request per debt.

#### Scenario: Creditor or stranger calls
- **WHEN** a user who is not the debtor requests a settlement
- **THEN** the result is not found and no request is created

#### Scenario: Duplicate pending
- **WHEN** a pending request already exists for the debt
- **THEN** the call fails and no second request is created

### Requirement: Reads are participant-scoped and bounded
`list_shared_expenses` SHALL return only shared expenses where the user is owner or participant. `list_shared_expenses` SHALL return at most 100 rows with total.

#### Scenario: Unrelated shared expense
- **WHEN** a shared expense involves only other users
- **THEN** it is not listed and `list_shared_expenses` with that `id` returns not found

### Requirement: Write audit
Each group write tool call, successful or failed, SHALL emit exactly one audit line with user id, credential kind and id, operation, resource id when known and status, and no request body.

#### Scenario: Refused call audited
- **WHEN** a non-admin calls `update_group`
- **THEN** one audit line records status 404 and the group id

### Requirement: User search tool
`search_users` SHALL match username only (exact first, then prefix) and return only `id`, `username` and `displayName` of other users, at least 3 characters, at most 10 results, never the caller and never users blocked in either direction.

#### Scenario: Short query or large limit
- **WHEN** `q` has fewer than 3 characters or `limit` exceeds 10
- **THEN** the call fails with a validation error

#### Scenario: Parity
- **WHEN** the same query is run through `GET /v1/users/search`
- **THEN** the data is identical

#### Scenario: No email exposure
- **WHEN** any result is returned
- **THEN** it contains no email or phone

### Requirement: Member add and group category tools
`add_group_member` (by `userId`) and `create_group_category` SHALL act as the credential's user, SHALL work only for the group's admin and an active group, and their descriptions SHALL state that they affect other users. `add_group_member` SHALL return the added user's public identity only. A non-admin or non-member SHALL get a not-found result, and a read credential SHALL be refused.

#### Scenario: Non-admin
- **WHEN** a member who is not an admin or a stranger calls either tool
- **THEN** the result is an error and no member, notification or category is created

#### Scenario: Admin adds and creates
- **WHEN** an admin adds a user and creates a category
- **THEN** the user is a `member`, is notified, no email is returned, and every member has access to the category

#### Scenario: Read key
- **WHEN** a read-only credential calls either tool
- **THEN** it is refused and nothing changes

### Requirement: Consent and blocking tools

MCP SHALL register `accept_shared_expense` and `reject_shared_expense` (id, optional participantId to answer one allocation line), `block_user` and `unblock_user` (userId) only for credentials holding `write`, and `list_blocked_users` for every credential, each using the same service, validation and errors as the web, acting only as the credential's user and emitting one `mcp.<tool>` audit line per write. Descriptions SHALL state that they affect other users.

#### Scenario: Accept
- **WHEN** a participant's write credential calls `accept_shared_expense` on a proposed share
- **THEN** the share is `accepted` and the owner is notified

#### Scenario: Not the participant
- **WHEN** another user's credential calls it
- **THEN** the result is a not-found error

#### Scenario: Read credential
- **WHEN** a read-only credential lists tools or calls a write tool
- **THEN** the write tools are absent or refused and nothing changes

### Requirement: Member role tool

For credentials holding `write`, `update_group_member_role` SHALL set a member's role (`admin` or `member`) with the same rules as `PATCH /v1/groups/:id/members/:userId`: group admins only (anyone else gets a not-found result), and demoting the last admin is refused with the last-admin message. Its description SHALL say it changes another user's access and to confirm first. `remove_group_member` SHALL refuse the last admin with the same message.

#### Scenario: Last admin demotion
- **WHEN** the only admin calls `update_group_member_role` with `role: "member"` for themself
- **THEN** the tool returns the last-admin error and the role is unchanged
