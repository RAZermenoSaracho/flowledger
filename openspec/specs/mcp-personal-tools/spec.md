# mcp-personal-tools Specification

## Purpose
Expose the authenticated user's personal operations (accounts, categories, transactions, imported-transaction review, debts, reports, currencies, notifications and profile preferences) as MCP tools that reuse the existing services with the same ownership rules, validation and errors as the web app, gated by read/write scopes.

## Requirements

### Requirement: Personal-finance tool set
The MCP server SHALL register, in addition to the existing six tools, these read tools for every credential: `list_debts`, `get_report`, `get_exchange_rate`, `list_notifications`, `list_imported_transactions`; and these write tools only for credentials holding the `write` scope: `create_account`, `update_account`, `set_account_archived`, `create_category`, `update_category`, `set_category_archived`, `delete_account`, `delete_category`, `delete_transaction`. Read tools SHALL carry `readOnlyHint: true`. `delete_account`, `delete_category` and `delete_transaction` SHALL carry `destructiveHint: true` and `idempotentHint: false`; `delete_account` and `delete_category` descriptions SHALL state that the delete is permanent, describe the effect on transactions, and instruct the assistant to obtain explicit user confirmation before calling. The `delete_transaction` description SHALL state that it is irreversible, removes only the caller's own transaction, and leaves other users' shares, payments and settlements unchanged. The `delete_category` description SHALL state that a group category used by other members' records cannot be deleted and should be archived. Archive tools SHALL carry `idempotentHint: true`.

#### Scenario: Read credential tool list
- **WHEN** a read-only credential lists tools
- **THEN** no write tool (including the three delete tools) is returned

#### Scenario: Write credential tool list
- **WHEN** a credential with `write` lists tools
- **THEN** 20 tools are returned and `delete_account`, `delete_category` and `delete_transaction` have `destructiveHint: true`

### Requirement: Read credentials cannot mutate
A tool call that mutates data SHALL be refused for a credential without `write`, even if the client names the tool directly, and SHALL change nothing.

#### Scenario: Read key calls delete_transaction
- **WHEN** a read-only credential calls `delete_transaction` for its own transaction
- **THEN** the call is refused and the transaction still exists

### Requirement: Ownership and identity
Every new tool SHALL act only as the credential's user, with ownership enforced by the existing service. An id belonging to another user SHALL be indistinguishable from a missing one. The tool inputs SHALL NOT include a user id. Other users in tool outputs (for example `list_debts` counterparties) SHALL be public identities (`id`, `username`, `displayName`) without email or phone; `get_profile` SHALL return the caller's own private fields plus `username` and `identityVisibility`. `list_debts` SHALL count only accepted shares and list proposed shares as awaiting acceptance.

#### Scenario: Cross-user mutation
- **WHEN** user A's write credential calls `update_account`, `set_account_archived`, `update_category` or `delete_transaction` with user B's id
- **THEN** the result is a not-found error and B's data is unchanged

#### Scenario: Cross-user reads
- **WHEN** user A calls `list_debts`, `list_notifications` or `list_imported_transactions`
- **THEN** no row belonging only to user B is returned

#### Scenario: Counterparty identity
- **WHEN** `list_debts` returns counterparties
- **THEN** each is `{ id, username, displayName }` with no email

#### Scenario: Awaiting acceptance
- **WHEN** a share is proposed
- **THEN** `list_debts` lists it as awaiting acceptance and excludes it from totals

### Requirement: Validation reuses shared schemas
Write tool inputs SHALL be parsed with the same shared Zod schemas as the REST routes, and keys outside the schema SHALL NOT reach the service.

#### Scenario: Unknown key ignored
- **WHEN** `update_account` is called with an extra key such as `userId` or `isArchived`
- **THEN** the key has no effect on the stored account

#### Scenario: Invalid input
- **WHEN** `create_category` is called with an invalid `type`
- **THEN** the result is an error and nothing is created

### Requirement: Archive semantics
`set_account_archived` and `set_category_archived` with `archived: true` SHALL soft-archive the record and with `archived: false` SHALL restore it. Repeating the same call SHALL leave the same final state. Permanent removal is the separate `delete_account` / `delete_category` tools.

#### Scenario: Archive then restore
- **WHEN** an account is archived and then restored
- **THEN** its transactions are untouched and the account is active again

### Requirement: Account and category delete via MCP
`delete_account` and `delete_category` SHALL call the same services as the web app's delete routes with the credential's user id and SHALL return `{ deleted: true, id }`. `delete_account` SHALL accept an optional `confirm` argument that only the literal `true` satisfies; its description SHALL state that confirming permanently detaches the account's transactions and deletes its holdings, and SHALL prefer `set_account_archived`. Without `confirm: true`, an account referenced by transactions or holdings SHALL NOT be deleted and the result SHALL be the same 409 message and counts as REST. Service errors SHALL surface as an MCP error result carrying the same message as the web/REST response.

#### Scenario: Delete a referenced account without confirm
- **WHEN** a write credential calls `delete_account` for an account with transactions and omits `confirm`
- **THEN** the result is an error with the confirmation-required message and nothing is deleted

#### Scenario: Delete an account
- **WHEN** a write credential calls `delete_account` with `confirm: true` for its own account
- **THEN** the account is gone and its transactions remain with a null account

#### Scenario: Delete an unreferenced account
- **WHEN** a write credential calls `delete_account` without `confirm` for an account with no references
- **THEN** the account is deleted

#### Scenario: Delete a category
- **WHEN** a write credential calls `delete_category` for its own category
- **THEN** the category is gone and its transactions remain uncategorized

#### Scenario: Read credential refused
- **WHEN** a read-only credential calls `delete_account` or `delete_category`
- **THEN** the call is refused and nothing is deleted

#### Scenario: Same error as the web path
- **WHEN** a write credential deletes another user's or an already-deleted id
- **THEN** the result is an error whose message equals the REST not-found message

### Requirement: Transaction delete via MCP
`delete_transaction` SHALL behave exactly like the existing `deleteTransaction` service.

#### Scenario: Delete a plain transaction
- **WHEN** the owner deletes a transaction
- **THEN** it is gone, related notifications are removed, and a second call returns not found

#### Scenario: Delete a transfer
- **WHEN** the owner deletes a transfer transaction
- **THEN** the single transfer row, and therefore both legs, are removed

#### Scenario: Delete a transaction with a shared expense
- **WHEN** the owner deletes a transaction that has a shared expense in which another user has a financial stake
- **THEN** only the owner's transaction is removed and the shared expense, participants and settlement requests remain unchanged

#### Scenario: Delete a settlement payment transaction
- **WHEN** the owner deletes a transaction created by an approved settlement
- **THEN** the settlement request remains with its status, only the caller's link to that transaction is cleared, and the other user's records are unchanged

### Requirement: Bounded lists
`list_debts` and `list_imported_transactions` SHALL return at most 100 rows per list and report the total. `list_notifications` SHALL return at most 50.

#### Scenario: Oversized import queue
- **WHEN** the user has 250 imported transactions
- **THEN** 100 rows are returned with `total` 250

### Requirement: Write audit
Each new write tool call, successful or failed, SHALL emit exactly one audit line with user id, credential kind and id, operation (`mcp.<tool>`), resource id when known and status, and no request body.

#### Scenario: Failed delete is audited
- **WHEN** a write credential calls `delete_transaction` with another user's id
- **THEN** one audit line records status 404 and the requested id

### Requirement: Report tool
`get_report` SHALL accept `type` of `summary`, `by_category` or `monthly_cashflow` plus the shared report filters, and SHALL return the same data as the corresponding REST route.

#### Scenario: Parity
- **WHEN** `get_report` and `GET /v1/reports/by-category` are called with the same filters
- **THEN** the data is equal

### Requirement: Parity tools
The MCP server SHALL register for every credential the read tools `get_transaction`, `list_currencies` and `get_profile` (all `readOnlyHint: true`), and only for credentials holding `write` the tools `update_imported_transaction`, `ignore_imported_transactions`, `unignore_imported_transactions`, `import_imported_transactions`, `update_preferences` and `mark_notifications_read`. `list_notifications` SHALL also return `unreadCount`. The ignore, unignore and import tools SHALL take `ids` (1 to 50) and no selection mode; the `import_imported_transactions` description SHALL say it creates real transactions and instruct the assistant to obtain explicit user confirmation. `update_preferences` SHALL accept only `name` and `preferredCurrency`. `mark_notifications_read` SHALL take exactly one of `id` or `all: true`. Each tool SHALL use the same services, validation and errors as its REST counterpart and each write SHALL emit one `mcp.<tool>` audit line.

#### Scenario: Tool visibility
- **WHEN** a read-only credential lists tools
- **THEN** the three read tools are present and none of the six write tools is

#### Scenario: Read credential refused
- **WHEN** a read-only credential calls any of the six write tools
- **THEN** the call is refused and nothing changes

#### Scenario: Non-pending row
- **WHEN** `ignore_imported_transactions` or `import_imported_transactions` includes a row that is not in the required status
- **THEN** the result is an error naming that row and every row is unchanged

#### Scenario: Limits
- **WHEN** an imported tool is called with more than 50 ids, no ids, or a selection object
- **THEN** the result is an error and nothing changes

#### Scenario: Cross-user
- **WHEN** user A calls `get_transaction`, `update_imported_transaction` or `mark_notifications_read` with user B's id
- **THEN** the result is a not-found error; the ignore/unignore/import tools act on nothing for B's ids

#### Scenario: REST parity
- **WHEN** the same user calls `get_transaction`, `list_currencies`, `get_profile` and the matching `/v1` routes
- **THEN** the data is equal; `list_notifications.unreadCount` equals `GET /v1/notifications/unread-count`

#### Scenario: Preferences limited
- **WHEN** `update_preferences` is called with `name`, `preferredCurrency` and an `email`
- **THEN** name and currency change and the email is unchanged

### Requirement: Credit-card billing tool
The MCP server SHALL register `get_credit_card` (`readOnlyHint: true`) for every credential.

The tool takes an account id and an optional page. It SHALL return the same billing data as `GET /accounts/:id/credit-card`, with the same validation, ownership and errors.

`create_account` and `update_account` SHALL accept the credit-card configuration fields, and `create_transaction` and `update_transaction` SHALL accept `creditCardKind`, all under the shared schemas. No other credit-card tool SHALL be added.

#### Scenario: Billing via MCP
- **WHEN** a read credential calls `get_credit_card` for its own card
- **THEN** debt, available credit and every period's figures equal the REST response

#### Scenario: Payment through MCP
- **WHEN** `create_transaction` creates a 6000 transfer from a debit account into a card
- **THEN** `get_credit_card` shows it as a payment, exactly as a web-created transfer

#### Scenario: Cross-user card
- **WHEN** a credential calls `get_credit_card` with another user's account id
- **THEN** the result is a not-found error

### Requirement: Holdings tools
The MCP server SHALL register three tools:
- `list_holdings` (`readOnlyHint: true`) for every credential;
- `search_securities` (`readOnlyHint: true`) for every credential;
- `update_holdings` only for credentials holding the `write` scope.

**`list_holdings`:** It takes an account id. It SHALL return the same body as `GET /accounts/:id/holdings`.

**`update_holdings`:** It takes an account id plus the `{ upsert, remove }` change set. Its behavior SHALL match `PATCH /accounts/:id/holdings`, with the same shared-schema validation, atomicity, ownership and errors.
- Its description SHALL state these rules:
  - holdings not mentioned are untouched;
  - `remove` permanently deletes holdings;
  - quantities and prices are exact decimal strings.
- It SHALL carry `destructiveHint: true`, because `remove` deletes.

`update_holdings` SHALL enforce the same holding-kind rules as REST (a `crypto` account accepts `crypto` holdings only), and its description and input schema SHALL list the five kinds, the `name` and `unit` fields for `other`, the listing fields `exchange` (MIC), `quoteCurrency` and `name` for `stock` and `etf`, that a `stock` or `etf` with an `exchange` is priced automatically unless a manual unit price is set, and that `stock`/`etf` without an `exchange` and `other` require a manual unit price.

`create_account` and `update_account` SHALL accept the `crypto` account type. No other holdings tool SHALL be added.

**`search_securities`:** It takes a query `q` (1-20 characters). It SHALL return the same body as `GET /currencies/securities`, and its description SHALL tell the assistant to pass the chosen result's `symbol`, `micCode`, `currency` and `name` to `update_holdings` as `code`, `exchange`, `quoteCurrency` and `name`.

#### Scenario: Read via MCP
- **WHEN** a read credential calls `list_holdings` for its own account
- **THEN** quantities, valuations and the aggregate equal the REST response

#### Scenario: Partial update via MCP
- **WHEN** `update_holdings` upserts one holding on an account with three holdings
- **THEN** only that holding changes, and the other two are untouched

#### Scenario: Kind rule via MCP
- **WHEN** `update_holdings` creates a `stock` holding in a `crypto` account
- **THEN** the result is a validation error and nothing changes

#### Scenario: Read credential cannot write
- **WHEN** a read-only credential lists tools
- **THEN** `update_holdings` is not returned, and `list_holdings` and `search_securities` are

#### Scenario: Cross-user account
- **WHEN** a credential calls either holdings tool with another user's account id
- **THEN** the result is a not-found error

#### Scenario: Search then link via MCP
- **WHEN** an assistant calls `search_securities` with `AAPL` and then `update_holdings` with `code` AAPL, `exchange` XNGS, `quoteCurrency` USD and no manual price
- **THEN** the holding is created as a provider-linked stock with source `market`

### Requirement: Credit-card billing period tool

The MCP server SHALL register `update_credit_card_period` only for credentials with `write`, with the same fields, validation and service as the REST route, and audit it as `mcp.update_credit_card_period`. Its description SHALL say the amount is the bank's payment to avoid interest, not the minimum payment, that `null` resets, and that no transaction is created.

#### Scenario: Replace then reset
- **WHEN** a write credential sets `statementAmount` twice and then sends `null`
- **THEN** `get_credit_card` shows the last value and then the calculated figures

#### Scenario: Read credential
- **WHEN** a read credential lists tools
- **THEN** `update_credit_card_period` is absent
