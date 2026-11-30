Status: APPROVED by the owner (2026-11-30, Odoo #202 chatter 2673). API phases implemented; web phase pending the #204 merge.

## Owner decisions (approved)

1. A repeated approval answers 409 with a clear message and never duplicates Transactions.
2. Batch approval: independent per-entry atomic approvals, continue after failures, per-entry results.
3. No MCP approve tool.
4. Direct settlements keep their behavior (no automatic Transactions), but the relevant user is clearly told in the UI to record the transaction in their own ledger, without implying balances changed. No redesign.
5. Settlement API responses stop exposing the other user's private account, category and transaction ids, preserving each party's own access.
6. Debtor side: a simple explanation of the automatically generated Transactions and their amounts before submitting a request; no full preview. The creditor approval preview stays.
7. Automatic creation of both Transactions on approval is mandatory.

## Why

Odoo #202. Approving a settlement request automatically creates the debtor expense `Transaction` and the creditor income `Transaction`. That behavior is OWNER-APPROVED AND STAYS. What is wrong is that it is invisible, not fully atomic, and under-specified at the edges:

- Neither the request form nor the approval form says that real ledger entries will be created, or what they will contain.
- Approval can fail on the debtor's side (archived account, stale category) with an error the creditor cannot act on.
- The post-approval "shared expense is settled" update runs after the commit; a crash between the two leaves a fully paid expense still `open`.
- Batch approval commits entry by entry and reports a single error, so the caller cannot tell which entries were applied.
- A retry after success answers 404 instead of saying the request was already approved.
- The settlement request payload returned to each party carries the other party's account, category and transaction ids and the debtor's account-currency amount.

Principle (unchanged): `Transaction` rows are the only money movements. `SettlementRequest` and `paidAmount` are debt-payment history and never change a balance on their own.

## What Changes

- **Approval preview**: a read-only endpoint returns the two Transactions approval would create, each side limited to what the viewer may see. The web approve form shows it and states that approving creates real ledger entries; the request form carries the same disclosure for the debtor.
- **One planning step shared by preview and approval**: a single service function validates and builds both Transaction payloads; the preview runs it without writing, approval runs it and writes. Web, REST and `/v1` (and any future MCP approve tool) go through it, so validation and messages cannot drift.
- **Atomic approval, tightened**: the "settled" status update moves inside the transaction; exchange-rate lookups move out of it; the debtor-side category is validated; failures are attributed to a side without leaking its data.
- **Duplicate safety**: keep the existing guards (request CAS, `paidAmount` CAS, `@unique` transaction ids) and make them observable: a retry of an already approved request returns 409 "already approved", never 404 or a second pair.
- **Batch approval** reports a per-entry outcome; each entry stays its own atomic unit.
- **Privacy**: settlement request responses stop carrying the counterparty's account, category and transaction ids and the debtor's account amount.
- **Direct settle** stays a non-Transaction path; its debtor notification and the UI now say that no transaction was created, balances did not change and the user should record the payment in their own ledger.

No schema change, no migration, no backfill, no new dependency, no data reset.

## Capabilities

### New Capabilities
- `settlement-transactions`: preview, atomicity, ownership, duplicate safety and cross-surface parity of the automatic settlement Transactions.

### Modified Capabilities
- `debts-views`: approval confirmation and disclosure UI (ADDED requirement).

## Non-goals

- Decoupling approval from Transaction creation, making it optional, or adding a manual recording step (REJECTED by the owner).
- Changing direct settle (`settleDebtDirectly` creates no Transactions and sends `settlement_payment_registration_needed`); see design D8.
- Settlement deletion and the approval remaining-balance text (Odoo #197), Debts page layout (Odoo #204).
- Allowing several pending requests per debt; changing the request flow's one-pending rule.
- An idempotency-key header or table (design D5 shows no gap that needs one).
- An MCP approve tool (approval stays REST and `/v1`; MCP exposes `request_settlement` only).

## Impact

`apps/api` debts (update/read/create services, one new `settlementPlan` service, controller, routes, `v1.groups.routes.ts`), `packages/shared` (preview query schema, response types), `apps/web` Debts (`ApprovalActions.tsx`, request form, `useDebtSettlementWorkflow.ts`, `debts.client.ts`, `types/debts.types.ts`), `docs/DOMAIN_LOGIC.md`, `docs/PUBLIC_API.md`. Sequencing against #197 and #204 is in design D10.

## Acceptance criteria (tests)

- Approval creates both Transactions (correct owners, links, `paidAmount`, status, settled expense).
- A duplicate approval returns 409 with no duplicates; concurrent approvals create one pair.
- Validation failures (creditor account, archived debtor account or category) roll back everything and leave the request pending.
- Batch approval reports per-entry outcomes with consistent state (partial failures).
- Counterparty account, category and transaction ids are absent from settlement payloads for both parties on REST and `/v1`.
- The preview is correct, matches what approval creates, never exposes the debtor's account, category or applied amount, and is 404 for non-creditors; `/v1` preview needs only a read key.
- #197 deletion workflows still pass; direct settle creates no Transactions.
