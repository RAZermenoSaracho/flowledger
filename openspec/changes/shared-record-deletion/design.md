## Context

Paths are under `apps/api/src/modules`; `U` = `debts/services/update.service.ts`. Line numbers are approximate (+/-5).

Coupling inventory:
- Settlement to Transaction: only `approveSettlement` (U:318-380) creates the debtor expense, creditor income and the `TransactionRelation` pair, in the same transaction as the `paidAmount` CAS (U:190). Direct settle (U:47-123) and reject write none.
- Transaction to shared side (allowed, #194): `transactions/services/delete.service.ts`, `update.service.ts`, `sharedTransactionCleanup.ts`.
- Net worth (`reports/services/financialOverview.service.ts`) is the only consumer of `paidAmount` outside debts; account balances and reports do not depend on settlements.
- Legacy bug: direct settle flips pending requests to approved at U:80 without applying them, and sets `paidAmount := shareAmount` with no row, so there is no per-payment record.

## Decisions

### D1. Principle
`Transaction` is the only record of real money movement. #197 operations touch `SharedExpense`, `SettlementRequest` and notifications only. Tests assert both users' `Transaction` and `TransactionRelation` rows are unchanged.

### D2. Direct settle
Same transaction as the `paidAmount` CAS: `settlementRequest.create` with status `approved`, amount = outstanding, `approvedAt`, debtor and creditor from `getDebtDirection`, and null account, category and transaction ids. Remove the pending-flip (U:80-86). Pending requests stay pending; if they now exceed the outstanding, approval fails per D4. The debtor is notified as today. REST-only.

### D3. Applied predicate (no migration, no `source` column)
`debts/utils/settlementApplied.ts` exports `isAppliedSettlement(request)`: status `approved` AND (`creditorAccountId` NOT NULL OR (`debtorAccountId` NULL AND `creditorAccountId` NULL)).
- Approval always sets `creditorAccountId` in the same transaction as the `paidAmount` CAS; every API-created request has `debtorAccountId` set. So approved with a creditor account = applied (including rows whose transactions were later deleted, since `creditorAccountId` is not an FK).
- Approved with both accounts null = new direct row (deletable).
- Approved with `debtorAccountId` set and `creditorAccountId` null = legacy flip artifact, never applied: delete returns 409 with a clear message; the row stays visible as history.

Legacy limitations (accepted under the pre-production policy, documented in `docs/DOMAIN_LOGIC.md`): legacy direct settles have no row and cannot be deleted; deleting a real approved row can reopen a debt whose legacy direct portion was paid; rows older than commit 4af4abb9 with both account ids null classify as direct. The floor guard (D5) prevents a negative `paidAmount`. No backfill, no cleanup SQL.

### D4. Approval
Keep the outstanding check (U:171), the request CAS pending to approved (U:182) and the `paidAmount` CAS (U:190); concurrent approve and direct settle serialize on the participant row lock, the loser gets 409 and its request claim rolls back. Only the 400 text changes: it states the remaining balance ("exceeds the remaining balance of X; the debt may have been settled directly"), with a distinct message when the outstanding is 0. Amounts are never modified and no state is added.

### D5. Delete settlement
`debts/services/delete.service.ts`, one `runSerializable` transaction, request-then-participant order (matches approve):
1. `settlementRequest.deleteMany({ where: { id, status: "approved", creditorUserId: userId } })` plus the `isAppliedSettlement` conditions. Count 0: 404 when no row matches the id, status or creditor (a debtor or stranger always gets 404); 409 "was never applied" for a flip artifact.
2. Floor check: amount <= `paidAmount`, else 409.
3. `paidAmount` CAS decrement, recompute the participant status with `participantStatus` (`debtCalculations.ts`).
4. Inline `sharedExpense.updateMany({ where: { id, status: "settled" }, data: { status: "open" } })` inside the same transaction (do not reuse `settleSharedExpenseIfComplete`, which runs outside the transaction).
5. Notify the debtor with `shared_expense_updated` and `participantId` metadata; no new enum value. No `Transaction` or `TransactionRelation` write.

Settlement transactions remain ordinary transactions. Their `TransactionRelation` row persists, but the related tab derives from requests (`transactions/read.service.ts:343`), so the settlement context disappears from it; the UI must tolerate a relation with no request. Specified and tested.

### D6. Delete shared expense
Owner only, atomic, Serializable. `deleteSharedExpense` drops `assertNoSettlementActivity`; the cascade removes participants and requests only; every `Transaction` stays. Participants are notified through the existing `shared_expense_updated`, with participant, payment and settlement counts in the message. Metadata ids point at deleted rows, so `notificationTarget.ts` falls back to `/debts` when the target is gone. `removeSharedExpense` is shared with unshare, so the guard lifts there too (owner decision 1, approved); participant removal keeps it. Net worth `owedToMe`/`iOwe` shifts without any account movement; documented, not UI text.

### D7. Surfaces
REST `DELETE /settlements/:id`; `/v1` `DELETE /v1/settlements/:id` (audit `settlement.delete`, `write`) and `DELETE /v1/shared-expenses/:id` (audit `sharedExpense.delete`, `write`); MCP `delete_settlement` and `delete_shared_expense`, both `write` scope and `destructiveHint: true`; descriptions say they notify the counterparty and never delete transactions. Params use a shared Zod schema. Ids are scoped by `creditorUserId` / `ownerUserId` in the query, so no existence leak.

### D8. Web
`deleteSettlement` and `deleteSharedExpense` clients and mutations. `ConfirmDialog` (`components/ConfirmDialog.tsx`) on the creditor's approved rows and on the owner's `SharedExpenseDetail` (type-the-title), stating exactly what disappears and what remains. No `canDelete` flag: the web has `creditorUserId`, and the server 409s artifacts with a message. `approvedSettlementRequests` (`debts/services/read.service.ts:79-82`) changes only if the web is verified not to receive the creditor's rows through `debtInclude`; verify first (task 5.1). The pending card must surface the new 400 message.

### D9. Known coupling
Approval still creates two Transactions and a relation, and fails if account or category validation fails. #197 does not change this; Odoo #202 covers decoupling. Documented in `docs/DOMAIN_LOGIC.md`.

## Owner decisions (resolved 2026-11-30, design APPROVED)

1. Unshare follows the delete rule: the guard is lifted for it too (yes).
2. Reuse `shared_expense_updated`; no new notification type.
3. Legacy unapplied approved rows are non-deletable with no cleanup and no automatic deletion; any legacy cleanup needs separate owner approval with the exact records listed.
4. Direct settle stays REST-only.
5. Automatic transaction creation on approval is unchanged; decoupling is tracked by Odoo #202.

## Risks

- Deleting history changes net worth figures without account movement; disclosed in docs.
- The floor guard rejects (409) a delete that would drive `paidAmount` negative, which can only follow legacy rows.
- Rollback is a code revert; no schema changed.

## Tests

- Unit (`mockDeep<PrismaClient>`): `isAppliedSettlement` table; direct settle creates the row, leaves pending, writes no Transaction; delete recompute, reopen, CAS 409, floor 409, artifact 409, non-creditor 404; expense delete with paid shares; approve messages (pending after direct settle returns 400 with nothing changed and no Transactions; two partial pendings exceeding the outstanding).
- Integration (Docker): both users' Transactions and TransactionRelations unchanged after settlement and expense delete (ids and counts); concurrent approve versus direct settle (one 409); concurrent delete versus delete and delete versus approve; `/v1` audit names and `read` key 403; MCP parity and hints; debtor and stranger 404; expense delete with accepted and paid shares; related tab after settlement delete.
- Web: dialogs, role-based buttons, type-the-title, `notificationTarget` fallback.

## Cross-cutting guarantees

- Approval never exceeds the remaining debt: it fails with a clear error stating the remaining balance and never adjusts the amount.
- Direct settle never approves pending requests.
- Settlement and expense deletion never create, modify or delete any Transaction or TransactionRelation; tests compare both users' transactions before and after.
- One shared service per operation is used by web, REST, `/v1` and MCP; controllers and tools hold no business logic.
- Concurrent conflicts return 409.
- Account balances are derived only from Transactions; settlement and shared-expense operations never change them.
