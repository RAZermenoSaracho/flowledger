## Why

Odoo #155 reported that hard-deleting an account orphans its transactions. Verified semantics today: deleting an account sets `Transaction.accountId` and `transferToAccountId` to NULL (transactions are kept, a transfer loses that leg), cascades `Holding` and `CreditCardPeriodOverride`, and clears `ProviderImportedTransaction.account`. The service is a bare delete and the web asks only `window.confirm`; REST, `/v1` and MCP delete with no friction, so an agent can detach a whole ledger in one call. Category and group deletes were already guarded by #199, so this change is narrowed to ACCOUNT deletion (the tracker description is stale on that point and is left untouched).

## What Changes

- The account delete service counts transactions referencing the account (`accountId` or `transferToAccountId`) and its holdings inside one Serializable transaction. With references and no explicit confirmation it throws 409 with a shared message and `details { transactionCount, holdingCount }`; nothing is deleted. With confirmation, or with zero references, it deletes exactly as today.
- Confirmation input: `?confirm=true` on `DELETE /accounts/:id` and `DELETE /v1/accounts/:id`, validated by a shared Zod query schema; MCP `delete_account` gets a `confirm: true` literal argument whose description says it permanently detaches transactions and deletes holdings and to prefer `set_account_archived`. Omitted means never delete an account with references.
- Web: the account delete uses the existing `ConfirmDialog` (extended minimally) with irreversibility, kept-transaction and deleted-holding counts, an "Archive instead" action and a typed account-name confirmation.
- Docs, API pages and spec deltas updated; no migration.

## Capabilities

### Modified Capabilities
- `public-rest-api`: account delete requires confirmation when references exist.
- `mcp-personal-tools`: `delete_account` gets the guard and `confirm`.
- `interface-parity`: the guard is identical on every surface.
- `account-form-view`: delete dialog content and typed confirmation.

## Impact

- `packages/shared` accounts schema and constants; `apps/api` accounts delete service and controller, MCP `delete_account`; `apps/web` `ConfirmDialog`, account detail page, accounts client and hook; `docs/api/rest-v1.md`, `docs/api/mcp.md`, `docs/domains/accounts/README.md`.
- Contract change: `DELETE /accounts/:id` and `/v1` may now return 409 where they returned 204 (an unconfirmed delete of a referenced account). No data migration.
