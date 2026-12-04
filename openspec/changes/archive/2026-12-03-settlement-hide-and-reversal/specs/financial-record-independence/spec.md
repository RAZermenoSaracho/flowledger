## REMOVED Requirements

### Requirement: The creditor can delete an applied settlement
**Reason**: Owner decision (Odoo #197, 2026-11-30): deleting must never reopen a debt. Replaced by "Deleting a settlement only hides it for the caller" and the separate two-party reversal in `settlement-reversal`.
**Migration**: The route, `/v1` route and MCP tool names are kept with hide semantics. No data migration: existing approved rows remain valid and become hideable and reversible.

## MODIFIED Requirements

### Requirement: Settlement and shared-expense deletion never touch transactions

Transactions are the only records of real money movement. Hiding a settlement, deleting a shared expense and direct settle SHALL NOT create, modify or delete any `Transaction` or `TransactionRelation` of any user. The only exception is an approved settlement reversal, which MAY delete a party's own automatic settlement transaction when it is verified and that party explicitly consented (see `settlement-reversal`). Existing automatic transaction creation on approval is unchanged. Tests SHALL compare both users' transactions and relations before and after, one shared service per operation SHALL serve web, REST, `/v1` and MCP, and account balances SHALL be derived only from Transactions.

#### Scenario: Transactions unchanged
- **WHEN** a settlement is hidden or a shared expense is deleted
- **THEN** every `Transaction` and `TransactionRelation` of both users has the same ids and counts as before

#### Scenario: Consented removal only
- **WHEN** a reversal is approved
- **THEN** only transactions whose owner consented and that passed verification are deleted
