## Why

Odoo #228: archiving an account, category or group should retire it from new choices without breaking history. Today the behavior is inconsistent. An audit of every archivable model (`Account`, `Category`, `Group`; no other model has `isArchived`) and every relationship to them found places where archived records are still offered or newly linkable, and places where an unrelated edit of a historical record is blocked because an unchanged archived link is re-validated.

Contract (owner approved):
- Archiving preserves historical relationships; historical records keep displaying archived references.
- Archived records are excluded from selectable alternatives in create and edit forms; the current archived value stays visible as the selected value.
- An existing archived relationship may stay unchanged during unrelated edits.
- A new or changed relationship to an archived record is rejected by the backend on every write path (web REST, `/v1`, MCP).
- A reactivated record is selectable again. Ownership and tenant isolation are unchanged.

## Audit

| Entity | Relationship field | Backend write path | Today | Gap |
|---|---|---|---|---|
| Transaction | `accountId`, `transferToAccountId` | `transactionValidation.assertOwnedRelations` via create/update | create rejects archived; update rejects unchanged archived | Fixed by #155 (PR #196), out of scope here |
| Transaction | `categoryId` (personal) | `assertOwnedRelations` | update re-validates when the body carries `categoryId`, even equal to the stored value | Unrelated edit that resends an archived category fails with 400 |
| Transaction | `expenseOffsetCategoryId` | `assertOwnedRelations` | same, and also re-validated whenever `groupId` is in the body | Same as above |
| Transaction | `groupId` | `assertGroupRelations` | `groupUnchanged` already skips the archived check | None (kept) |
| Transaction | `categoryId`, `expenseOffsetCategoryId` of a group transaction | `assertGroupRelations`, `groups/read.assertCategory` (requires `group.isArchived = false`) | rejects an archived category and any category of an archived group, changed or not | Unrelated edit of a transaction in an archived group, or with an archived group category, fails |
| ProviderImportedTransaction | `categoryId` | `assertImportedTransactionCategory` in import and update of staged rows | rejects archived on every call, including unchanged staged value | Editing other fields of a staged row with an archived category fails; import (a new transaction) correctly rejects |
| ProviderImportedTransaction to Transaction | `accountId` from `ProviderAccount.accountId` | `createImportedTransactionsInTx` | no archived check | Import creates a transaction on an archived linked account |
| ProviderAccount | `accountId` (link) | `providerConnections.create` `assertUserAccount` | owner check only | A provider account can be newly linked to an archived account |
| SettlementRequest | debtor/creditor account, category, offset category | `settlementValidation.*` at request and approval | rejects archived at create and approval (spec: "Approval validates both sides") | None: approval creates new transactions, so it correctly rejects |
| NotificationModel | `bindings` (account, category, group slots) | `notificationModels/read.assertBindingsValid` from create, update, library install/update | rejects archived; update re-validates every binding whenever `bindings` or `slots` is sent | Renaming slots or sending the unchanged bindings fails once a bound record is archived |
| Holding, CreditCardPeriodOverride | `accountId` | holdings and card services | scoped by `userId`, no archived check | Not a selectable relationship (child rows edited through the account); no change |
| Category | `groupId` | `addGroupCategory` | rejects archived group | None |
| GroupMember | `groupId` | `addGroupMember` | rejects archived group | None |

Web selectors:

| Selector | Archived offered | Current archived value kept |
|---|---|---|
| Transaction account, destination, category, group (`TransactionDetailsFields`) | Hidden, except current (accounts after #155) | Yes (helper `selectableCategories`) |
| Debts settlement account select (`ApprovalActions`, `PersonDebtDetail`) | Offered (every account listed) | n/a (new choice) |
| Imported transaction category (`ImportedTransactionCard`) and batch category (`ImportedTransactionSelectionToolbar`) | Offered | Card: no, selected archived staged value would be dropped |
| Notification model slot bindings (`useBindingOptions`, `ModelSlotsTable`) | Hidden | No, an archived bound record disappears from the select |
| Filters, reports, search chips | Not relationship fields; unchanged | n/a |

`web REST`, `/v1` and MCP reach these write paths through the same services (`createTransaction`, `updateTransaction`, import, notification model services), so a service fix covers every surface; parity is proven with integration tests.

## What Changes

- Backend: `updateTransaction` passes `undefined` to `assertOwnedRelations` for a `categoryId` or `expenseOffsetCategoryId` equal to the stored value (so an unchanged personal category is not re-validated), and for a stored group category when the group and category are unchanged (group membership and access are still checked); `assertOwnedRelations` itself is unchanged. `assertCategory` gets the same "unchanged" escape hatch. A changed or new link stays rejected. Reuses the #155 pattern (`body.x === existing.x ? undefined : body.x`).
- Imported rows: updating a staged row does not re-validate an unchanged archived category; importing still rejects an archived category. Import and provider-account linking reject an archived `Account` with 400 (new relationship).
- Notification models: bindings equal to the stored binding for the same slot key and kind are not re-validated as active; new or changed bindings must be active (ownership always enforced).
- Web: debts settlement account selects hide archived accounts; imported transaction category selects hide archived categories except the row's current one (labelled "(archived)"); notification model binding selects keep the current archived binding selected and labelled. Category selects reuse `selectableCategories`; no new abstraction.
- Reactivation: no code, covered by tests that a restored record is selectable and linkable again.
- No migration; no data change.

## Dependency

Requires #155 (PR #196, branch `razs/155-archived-account-edit`, change `confirm-account-delete`) to merge first. It already covers transaction `accountId` and `transferToAccountId` (backend skip-when-unchanged, `selectableCategories` reused for account selectors) and adds a `Transactions keep their link to an archived account` requirement to `interface-parity`. This change adds a distinct requirement for the remaining relationships and touches the same files (`transactions/services/update.service.ts`, `transactionValidation.service.ts`, `TransactionDetailsFields.tsx`, `pages/Transactions/utils/transactions.ts`), so implementation is rebased on #155 and does not redo its account logic.

## Capabilities

### Modified Capabilities
- `interface-parity`: archived relationship semantics are identical on web, REST, `/v1` and MCP.
- `notification-models`: unchanged archived bindings survive updates; selects keep the current archived binding.

## Impact

- `apps/api`: `transactions/services/{update,transactionValidation,create,importedTransactionValidation}.service.ts`, `groups/services/read.service.ts` (`assertCategory`), `accounts/services/providerConnections.create.service.ts`, `notificationModels/services/{read,update,library}.service.ts` and tests, plus integration tests.
- `apps/web`: `pages/Debts/components/{ApprovalActions,PersonDebtDetail}.tsx`, `pages/Transactions/components/{ImportedTransactionCard,ImportedTransactionSelectionToolbar}.tsx`, `pages/Transactions/utils/transactions.ts`, `pages/NotificationModels/hooks/useBindingOptions.ts` and `components/ModelSlotsTable.tsx`.
- Docs: `docs/domains/transactions/README.md`, `docs/domains/transactions/imports.md`, `docs/domains/notifications/notification-models.md`, `docs/api/rest-v1.md`, `docs/api/mcp.md` (error semantics wording).
- Contract: no new fields; requests that resend an unchanged archived link now succeed where they returned 400; linking or importing against an archived account now returns 400 where it succeeded.

## Owner decisions (decided)

- Importing a pending row whose linked account is archived is rejected with 400 (a new relationship); a ProviderAccount cannot be newly linked to an archived account.
- Holdings of an archived account stay editable (unchanged).
