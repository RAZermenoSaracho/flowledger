## Context: how it works today (file:line against `51f25789`)

Request: `createSettlementRequest` (`debts/services/create.service.ts:23-160`) runs Serializable, rejects a second pending request per debt (`:85-98`), validates the debtor's account (`:58`, `assertSettlementAccount`) and expense category (`:67`), and stores `debtorAccountId`, `debtorAccountAmount`, `debtorCategoryId` on the `SettlementRequest`. It notifies the creditor (`:130`, inside the tx).

Approval: `approveSettlement` (`debts/services/update.service.ts:126-425`), one default (ReadCommitted) `prisma.$transaction`:
1. `findFirst` by `{ id, creditorUserId: userId, status: "pending" }` (`:137-158`): non-creditors and non-pending both give 404.
2. Direction and outstanding checks (`:162-176`), then CAS `updateMany` on request status (`:182`, 409 on loss) and on `paidAmount` (`:190`, 409 on loss). `paidAmount` is incremented and `participantStatus` recomputed.
3. Defensive "transactions already exist" check (`:219`, unreachable on a fresh pending row; the `@unique` on `debtorTransactionId` / `creditorTransactionId`, `schema.prisma:532-533`, is the real guard).
4. Validates the debtor account (`:243`, stored `debtorAccountId`) and the creditor account/category/offset category (`:248-271`). The debtor's stored `debtorCategoryId` is NOT re-validated before use (`:328`).
5. Two `getExchangeRate` lookups (`:299-310`, via `resolveTransactionCurrencyFields`, can hit the network) run INSIDE the interactive tx.
6. Creates the debtor expense (`:318`) and creditor income (`:333`), both dated `approvedAt`, and two `settlement_payment` `TransactionRelation` rows (`:350`). Links ids on the request (`:365`). Sends `settlement_approved` to the debtor inside the tx (`:390`).
7. After commit: `settleSharedExpenseIfComplete` (`:420`, `:30-44`) is a separate statement, not in the tx.

`approveBatchSettlements` (`:428-446`) loops `approveSettlement`: each entry commits alone; the first failure aborts the loop and the response is only that error.

Direct settle: `settleDebtDirectly` (`:47-123`) sets `paidAmount := shareAmount` and flips pending requests to approved, creates NO Transactions, and sends `settlement_approved` plus `settlement_payment_registration_needed` ("Register the payment as a transaction when ready", `:106-108`) to the debtor. (Odoo #197 replaces the flip with a direct row; the no-Transaction rule is unchanged.)

Surfaces: web `POST /settlements/:id/approve` and `/approve/batch` (`debts.routes.ts:48-58`, controller `update.controller.ts:18-35`); `/v1/settlements/:id/approve` (`v1.groups.routes.ts:124`, audit `settlement.approve`, `write` scope) calls the same controller and service; MCP has no approve tool (`mcp.groups.integration.test.ts:116` asserts that). Web: `ApprovalActions.tsx` (account, converted amount, income category, offset category, Approve/Reject, no disclosure), `PendingRequestsTab.tsx:182`, `useDebtSettlementWorkflow.ts:104-135`.

Data exposure: `listDebts` (`read.service.ts:57-95`) and `debtInclude` (`debtInclude.ts:17-25`) return every scalar of `SettlementRequest` to both parties, including `debtorAccountId`, `debtorAccountAmount`, `debtorCategoryId`, `creditorAccountId`, `creditorCategoryId` and both transaction ids. Ids are not resolvable across users (account/category/transaction reads are scoped by `userId`), but `debtorAccountAmount` reveals that the debtor's account uses another currency.

Tests today: unit (`debts/services/tests/update.service.test.ts:234-505`: 404, direction, exceeds outstanding, already-has-transactions 409, happy path pair + relation, applied amounts incl. cross-currency, batch sequential, CAS 409s), controller, `v1.groups.integration.test.ts:294-340` (roles, 404/403, one pair created, replay 404), `recordIndependence.integration.test.ts`. Gaps: no real-DB concurrency test, no mid-failure rollback test, no test that the debtor category is revalidated, no payload-privacy test, no web test of a disclosure.

## Goals / Non-goals

Goals: transparent, atomic, secure, duplicate-safe approval that still creates both Transactions automatically. Non-goals: see proposal.

## Decisions

### D1. One planning function, two callers
New `debts/services/settlementPlan.service.ts` exports `planSettlementApproval(client, userId, settlementRequestId, body)`: loads the pending request scoped to the creditor, runs every validation currently in `approveSettlement` (direction, outstanding, both accounts, both categories, offset category, applied amounts, currency fields) and returns `{ request, debt, debtorTransactionData, creditorTransactionData, paidAmount, status }`. `approveSettlement` = plan + writes. The preview endpoint = plan, no writes. Because the same function produces both, the preview cannot promise something approval then rejects, and web, REST and `/v1` cannot diverge.

### D2. Preview contract (privacy by construction)
`GET /settlements/:id/approval-preview?accountId&accountAmount&categoryId&expenseOffsetCategoryId` (`/v1/settlements/:id/approval-preview`, `read` scope; shared Zod query schema). Creditor only (others 404). Response:
- `own`: the creditor's income Transaction: `type`, `amount`, `currency`, `accountId` and account name, `accountAmount` and account currency, category and offset category names, `date` (`"on approval"`, since it is set to `approvedAt`), `name`, `notes`.
- `counterparty`: only `{ role: "debtor", label (public user label), type: "expense", amount, currency, date: "on approval" }`. No account, account amount, account currency or category.
- `debt`: `outstandingBefore`, `outstandingAfter`, `statusAfter`.
- `blockers`: list of `{ side: "you" | "requester", code, message }` from the plan's validations (no ids, no names of the other side's resources). An empty list means approval would succeed now.
The same shape, mirrored, backs a debtor-side summary for the request form: own expense detail, creditor side amount/currency only. Nothing in the preview is persisted.

### D3. Atomicity and ownership
All writes stay in one `prisma.$transaction`: request claim, `paidAmount` CAS, both Transactions, both relations, request links, `settlement_approved` notification, and (moved in) the shared-expense `settled` update via inline `updateMany` (as #197 D5 does for reopen), so there is no post-commit step. Exchange-rate lookups are computed BEFORE the transaction (they are valuation fields, derived from amount and currency only) and passed in; the interactive tx then holds locks for DB work only. Each Transaction is created with `userId` of its own party; neither party gets an edit path to the other's row (existing ownership scoping unchanged). Any thrown error rolls back every write, including notifications.

### D4. Validation and error attribution
Approval re-validates the debtor's stored account AND category (the category is currently unchecked, `update.service.ts:328`). A failure is reported by side and actionable without exposing the other party's data: for the creditor, "The requester's account is no longer available. Reject this request and ask them to submit a new one." / "Your deposit account is archived. Choose another account." Errors never contain ids. Ledger validation failures leave the request pending and unchanged.

### D5. Concurrency and duplicate strategy
Guards that already make a second pair impossible: (1) `updateMany` CAS `pending -> approved` (`:182`); the loser gets 0 rows and a 409; (2) `paidAmount` CAS (`:190`); (3) `@unique` `debtorTransactionId` / `creditorTransactionId`; (4) one pending request per debt, Serializable at creation (`create.service.ts:152`). Concurrent approvals, double-clicks and API retries therefore resolve to exactly one winner. Decision: keep ReadCommitted plus CAS for approval. Serializable would add `P2034` retries for no extra safety here because every contended row is guarded by a single-row CAS, and it would conflict with #197's approach (same locks, request-then-participant order). No idempotency key: the request id is the natural key and status is the state machine. Gap fixed: a retry of an already approved request now returns 409 "This settlement request was already approved" (distinguished from a missing one via a second scoped `findFirst` outside the claim path) instead of 404. The web disables the button while pending (`isActing`) and refetches on 409.

### D6. Post-commit side effects
After D3 there are none that affect correctness. The `settlement_approved` notification is written in the same tx, so a rollback cannot leave a notification for a failed approval and a commit cannot lose it. `settlement_requested` and `settlement_rejected` are unchanged.

### D7. Batch approval
Keep per-entry atomic units (no cross-entry transaction: one bad entry should not block unrelated approvals, and requests can belong to different debts). Change the contract: the response is `{ results: [{ settlementRequestId, status: "approved" | "failed", settlement?, error? }] }`, processing continues after a failed entry, and the web shows which succeeded and which failed. Re-submitting the batch is safe because already approved entries answer 409 (D5) and report as failed-already-approved. Owner decision 2 covers all-or-nothing instead.

### D8. Request-based settlement versus direct settlement
Request-based approval is the only path that creates Transactions. `settleDebtDirectly` marks the debt paid without Transactions and tells the debtor to register the payment themselves via `settlement_payment_registration_needed`. This is a real asymmetry: after a direct settle the creditor's ledger has no income and the debtor's has no expense unless each records them by hand. #202 does not change it (owner instruction). Documented in `docs/DOMAIN_LOGIC.md`; the question of whether direct settle should also create Transactions is raised as owner decision 4 and, if wanted, becomes a separate task.

### D9. Payload privacy
Add a `publicSettlementRequest(request, viewerUserId)` projection used by `listDebts`, `debtInclude` consumers and the approve/request responses: a party gets its own `*AccountId`, `*CategoryId`, `*TransactionId` and amounts, and the counterparty's are removed. Web types (`types/debts.types.ts:15-20`) already mark them optional; no web code reads them (only `notificationTarget.ts:97-98` reads transaction ids from notification metadata, which stays). `debtorAccountAmount` is never shown to the creditor.

### D10. Sequencing with #197 and #204
- #197 (design APPROVED, implemented on `razs/task-197`) edits `approveSettlement` only for the 400 text and `settleDebtDirectly` (direct row, no flip), and adds `debts/services/delete.service.ts`. #202 restructures `approveSettlement`. Land #197 first; #202 phase 1 rebases onto it and preserves its remaining-balance messages. Delete settlement never touches Transactions (unchanged).
- #204 is web-only: `PersonDebtDetail.tsx`, `DebtTable.tsx`, request form, tabs, `useDebtSettlementWorkflow.ts` request feedback. #202 touches `ApprovalActions.tsx`, `PendingRequestsTab.tsx` (approval part) and the request form disclosure. Shared file: `useDebtSettlementWorkflow.ts`. Land #204 before #202's web phase, or rebase; #202 adds a preview query and a confirmation step without moving #204's controls. Neither task should re-edit the other's components.
- Order: #197, #204, then #202 (API phases may start earlier and are independent of #204).

## Current vs proposed approval flow

Current: click Approve -> `POST approve` -> one tx (claim, CAS, validate, FX lookups, create pair, relations, notify) -> commit -> separate "settled" update. No disclosure; creditor learns the outcome only from the response.

Proposed: open approval form -> `GET approval-preview` (debounced on field change; shows own income Transaction, the debtor's expense amount, debt effect, blockers) -> checkbox-free explicit confirm button "Approve and create 2 transactions" -> `POST approve` -> FX lookups, then one tx (claim, CAS, plan validation, create pair, relations, links, notify, settled update) -> commit. A 409 refetches debts and shows "already approved".

## Risks / Trade-offs

- Preview and approval can still diverge if state changes between them (account archived, debt settled directly). Mitigation: approval re-runs the same plan and returns the same side-attributed errors; preview text says "checked just now".
- Stripping fields from `SettlementRequest` payloads could break a client that reads them. Mitigation: grep shows no web reader; `/v1` documents the shapes in `docs/PUBLIC_API.md`; call out in the PR.
- Moving FX lookups out of the tx means the stored rate can be a few hundred ms older than the approval instant. Valuation only, never a native balance.
- Batch contract change is breaking for API clients of `/approve/batch`; only the web uses it.
- Rebase conflicts with #197 in `update.service.ts`: mitigated by sequencing.

## Migration

None. No schema change, no backfill, no data reset. Existing approved requests and linked Transactions are untouched.

## Owner decisions (APPROVED 2026-11-30; recommended defaults adopted, 4 and 6 refined)

1. Retry of an already approved request: 409 with a clear message (default) versus 200 replay of the original result.
2. Batch approval: per-entry results, continue on failure (default) versus all-or-nothing.
3. Add an MCP `approve_settlement` tool? Default no (the tool list is asserted to exclude it).
4. Direct settle keeps creating no Transactions. APPROVED refinement: the UI (and the debtor notification) clearly tell the relevant user to record the transaction in their own ledger, without implying balances changed.
5. Strip counterparty ids from settlement payloads in this change (default yes) or defer to a separate security task.
6. Debtor request form: a simple explanation of the automatic Transactions and their amounts, no full preview (approved).

## Implementation notes (API phases)

- `planSettlementApproval` returns the plan only; rate lookups are the separate `resolveSettlementCurrencyFields`, which `approveSettlement` runs on the loaded request before opening the transaction. The preview skips them.
- Preview field names: `own`, `counterparty`, `debt`, `blockers`; amounts are decimal strings after `serialize`. The `dateRule` is `"at_approval"`.
- Batch response: `{ results: [{ status: "approved", settlementRequestId, settlementRequest, debt } | { status: "failed", settlementRequestId, statusCode, error }] }`. The web client reads `results` and must handle the new entry shape in the web phase.
- `withSettlementPrivacy` is a deep projection applied at the end of every debts service that returns settlement requests (list, request, approve, reject, direct settle, delete); `GET /transactions/:id` already scopes related settlements to the caller.
- Direct-settle atomicity is unchanged (its `settled` update still runs after commit, as in #197); only approval moved it inside the transaction.
- Isolation: approval stays ReadCommitted with compare-and-set claims. RepeatableRead and Serializable were tried or rejected: they turn the existing "approve while the original transaction is deleted" race into a 409, which the shipped contract forbids. Instead the request load detects a half-applied detach (shared expense still points at a transaction that is gone) and reloads, up to three times.
