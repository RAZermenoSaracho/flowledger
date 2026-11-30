## Why

Odoo #197. A creditor cannot undo a mistaken settlement, and an owner cannot delete a shared expense once anyone accepted or paid it. Direct settle also corrupts history: it flips pending requests to approved without applying them, and leaves no per-payment record, so a direct payment can never be undone.

Status: PROPOSED. Awaiting owner approval; nothing here is implemented, and the owner decisions in design.md must be confirmed first.

Principle: Transactions are the only records of real money movement. `SharedExpense` (the obligation) and `SettlementRequest` (payment history) are coordination records. #197 never creates, modifies or deletes any `Transaction` or `TransactionRelation`.

## What Changes

- **Direct settle** (`settleDebtDirectly`, stays REST-only): in the same transaction as the `paidAmount` compare-and-set, insert an approved `SettlementRequest` for the outstanding amount with null account, category and transaction ids. Stop flipping pending requests to approved; they stay pending. The debtor is notified as today.
- **Delete settlement** (new, creditor only): `DELETE /settlements/:id`, `DELETE /v1/settlements/:id` (audit `settlement.delete`, `write`), MCP `delete_settlement`. Decrements `paidAmount`, recomputes the share status, reopens a settled expense, deletes the row, notifies the debtor.
- **Delete shared expense**: owner only. The REST route exists; add `DELETE /v1/shared-expenses/:id` (audit `sharedExpense.delete`) and MCP `delete_shared_expense`. The accepted-or-paid guard is dropped for delete and (default) for unshare; it stays for participant removal. Participants are notified.
- **Approval of a settlement** keeps its checks; the 400 text states the remaining balance. No amount is ever modified and no state is added.
- No migration. The applied-versus-artifact distinction is a predicate, `isAppliedSettlement`; legacy flip artifacts stay visible as history and are not deletable.
- Existing automatic transaction creation on approval is UNCHANGED. It is a known coupling; decoupling is a separate Odoo intent.
- Spec contradictions are modified or removed (see Capabilities), plus `docs/DOMAIN_LOGIC.md` and `docs/DATA_MODEL.md`.

## Capabilities

### Modified Capabilities
- `financial-record-independence`: reversal is now settlement deletion; the OD2 delete guard is removed; adds the settlement-deletion and direct-settle requirements.
- `transaction-sharing-conversion`: unshare and delete guards.
- `mcp-group-tools`: adds `delete_settlement` and `delete_shared_expense`.
- `public-rest-api`: adds the two `/v1` DELETE routes.
- `debts-views`: delete actions and confirmations.

## Non-goals

- Decoupling approval from transaction creation (separate Odoo intent).
- Reversing or deleting any Transaction; offsetting entries.
- Cleaning up legacy flip artifacts or legacy direct settles (no backfill, no SQL).
- Direct settle on web, `/v1` or MCP.
- A new notification type, a `source` column, a `canDelete` flag.

## Impact

`apps/api` debts (update, new delete service, util `settlementApplied.ts`), shared-expenses (delete, apply), v1 and MCP routes; `packages/shared` params schema; `apps/web` Debts and Shared Expense pages, clients, `notificationTarget.ts`; `docs/DOMAIN_LOGIC.md`, `docs/DATA_MODEL.md`; code comments at `v1.groups.routes.ts:38` and `tools.groups.controller.ts:100`. No schema change, no new dependency.
