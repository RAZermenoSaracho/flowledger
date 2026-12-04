Design APPROVED 2026-11-30; pre-implementation review applied. Implement in this order; tick each box when done.

## 1. Shared schemas (first)

- [x] 1.1 `packages/shared`: params schemas for `DELETE /settlements/:id` and `DELETE /shared-expenses/:id`.
- [x] 1.2 `packages/shared/src/schemas/mcp.ts`: `deleteSettlementToolSchema`, `deleteSharedExpenseToolSchema`, with tests.

## 2. API services (one shared service per operation; each test beside its service)

- [x] 2.1 `debts/utils/settlementApplied.ts` (`isAppliedSettlement`, also the Prisma `OR` fragment) and table test.
- [x] 2.2 `settleDebtDirectly`: insert the approved row (null account, category, transaction ids) in the `paidAmount` CAS transaction; remove the pending-flip; keep the debtor notifications, including `settlement_payment_registration_needed`. Unit test: row created, pending untouched, no Transaction write.
- [x] 2.3 `approveSettlement`: 400 states the remaining balance (distinct text when 0), never adjusts the amount, 409 on concurrent conflict. Unit tests: pending after direct settle, two partial pendings exceeding the outstanding.
- [x] 2.4 `debts/services/delete.service.ts` per design D5 (findFirst, 404/409 checks, floor, deleteMany count 1, CAS, recompute, reopen, notify). Unit tests: recompute, reopen, CAS 409, floor 409, flip artifact 409, non-creditor 404, repeat 404, and a legacy applied row with deleted transactions (ids null, `linkedTransactionDeletedAt` set, `creditorAccountId` set) IS deletable.
- [x] 2.5 `shared-expenses/apply.service.ts` `removeSharedExpense`: add a message parameter (counts only for explicit delete; unshare and transfer-flip text unchanged), widen `existing` to include participants' `paidAmount`; expense-delete notification metadata omits `sharedExpenseId`, `participantId`, `transactionId`. Lift only the unshare guard (:78); keep `assertRemovable` for participant removal.
- [x] 2.6 `shared-expenses/services/delete.service.ts`: drop `assertNoSettlementActivity`, Serializable. Unit test with accepted and paid shares.

## 3. Routes (REST, /v1, MCP)

- [x] 3.1 REST `DELETE /settlements/:id` (controller, route); `DELETE /shared-expenses/:id` uses the updated service.
- [x] 3.2 `/v1` `DELETE /v1/settlements/:id` (audit `settlement.delete`) and `DELETE /v1/shared-expenses/:id` (audit `sharedExpense.delete`), `write` scope; update the comment and route count at `v1.groups.routes.ts:38`.
- [x] 3.3 MCP `delete_settlement` and `delete_shared_expense` (`write`, `destructiveHint: true`, descriptions: notifies the counterparty, never deletes transactions); fix the comment at `tools.groups.controller.ts:100`.
- [x] 3.4 Update tests asserting old behavior: `v1.groups.integration.test.ts:234` (expected 404 for `DELETE /v1/shared-expenses/:id`), `mcp.groups.integration.test.ts` and `tools.groups.controller.test.ts` tool counts.

## 4. Web

- [x] 4.1 `ConfirmDialog.tsx`: add ONE optional `requireText` prop (Confirm disabled until the input matches) and derive `titleId` per instance; test in `components/tests/ConfirmDialog.test.tsx`.
- [x] 4.2 `deleteSettlement` and `deleteSharedExpense` clients and mutations.
- [x] 4.3 Delete button for the creditor on the debt's `settlementRequests` rows (`debtInclude`); do NOT change `approvedSettlementRequests`. Verify `debtDisplay.ts` renders approved rows with null ids and no deleted flag without a "register payment" prompt.
- [x] 4.4 New delete UI on `SharedExpenseDetailPage` using `requireText` (type the title), stating what disappears and what remains; server errors shown, including the approval remaining-balance message on the pending card.
- [x] 4.5 Debts page tolerates unknown `sharedExpenseId`/`debtId` query params; test. `notificationTarget.ts` stays unchanged.
- [x] 4.6 Related tab tolerates a `TransactionRelation` with no request; test.

## 5. Docs

- [x] 5.1 `docs/DOMAIN_LOGIC.md`: direct settle rewrite (incl. `settlement_payment_registration_needed`), fix :128-129 and :224, delete rules, legacy limitations, net-worth note, known coupling (Odoo #202).
- [x] 5.2 `docs/DATA_MODEL.md`: settlement row semantics and the applied predicate.
- [x] 5.3 `docs/PUBLIC_API.md`: line :85, the route table and the MCP tool list.

## 6. Cross-cutting tests (Docker integration)

- [x] 6.1 Cross-user isolation: debtor and stranger get 404 on settlement delete; non-owner gets 404 on expense delete.
- [x] 6.2 Balance-untouched: both users' Transactions and TransactionRelations (ids and counts) and account balances unchanged after settlement and expense delete.
- [x] 6.3 Notifications: `shared_expense_updated` for debtor and participants, no new type, metadata as in design D5/D6.
- [x] 6.4 Concurrency: approve vs direct settle, delete vs delete, delete vs approve; the loser gets 409.
- [x] 6.5 `/v1` audit names and read-key 403; MCP parity and hints.
- [x] 6.6 `npm run typecheck`, `npm run lint`, `npm run test`.

## 7. Archive

- [x] 7.1 Sync the deltas into `openspec/specs/` when archiving.
