## MODIFIED Requirements

### Requirement: Group tool set
The MCP server SHALL register for every credential: `list_groups`, `list_shared_expenses`, `search_users` and `list_blocked_users` (all `readOnlyHint: true`; an optional `id` returns that one record, with members for a group); and only for credentials holding `write`: `create_group`, `update_group`, `set_group_archived`, `remove_group_member`, `create_shared_expense`, `request_settlement`, `add_group_member`, `create_group_category`, `accept_shared_expense`, `reject_shared_expense`, `block_user`, `unblock_user`, `delete_settlement`, `delete_shared_expense`. No MCP tool SHALL approve or reject a settlement, settle a debt directly, delete a group, update a shared expense, or request settlements in batch. Descriptions of tools that notify or change access for other users SHALL say so. `remove_group_member`, `delete_settlement` and `delete_shared_expense` SHALL carry `destructiveHint: true`; the `delete_settlement` and `delete_shared_expense` descriptions SHALL state that they notify the counterparty and never delete transactions.

#### Scenario: Read credential
- **WHEN** a read-only credential lists tools
- **THEN** the four read tools are present and none of the write tools

#### Scenario: Forbidden operations absent
- **WHEN** a write credential lists tools
- **THEN** no tool for settlement approve or reject, direct settlement, group delete, shared-expense update or batch settlement exists

#### Scenario: Delete tools
- **WHEN** a write credential lists tools
- **THEN** `delete_settlement` and `delete_shared_expense` are present with `destructiveHint: true`, and calling them behaves like the REST routes (creditor-only and owner-only, otherwise not found)
