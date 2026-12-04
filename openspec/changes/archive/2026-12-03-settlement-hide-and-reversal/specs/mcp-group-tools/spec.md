## MODIFIED Requirements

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
