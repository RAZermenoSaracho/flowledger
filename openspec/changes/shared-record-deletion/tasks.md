Design APPROVED 2026-11-30. Implement in this order; tick each box when done.

## 1. API services (one shared service per operation, used by REST, /v1 and MCP)

- [ ] 1.1 `debts/utils/settlementApplied.ts`: `isAppliedSettlement` plus table test.
- [ ] 1.2 `settleDebtDirectly`: insert the approved row (null account, category, transaction ids) in the `paidAmount` CAS transaction; remove the pending-flip so pending requests stay pending; keep the debtor notification.
- [ ] 1.3 `approveSettlement`: 400 text states the remaining balance (distinct text when 0); never adjusts the amount; concurrent conflicts return 409.
- [ ] 1.4 `debts/services/delete.service.ts` per design D5 (Serializable, request delete first, floor check, CAS, status recompute, inline reopen, `shared_expense_updated` notification).
- [ ] 1.5 `shared-expenses/services/delete.service.ts`: drop `assertNoSettlementActivity`; lift it for unshare in `removeSharedExpense`; keep it for participant removal; message carries counts.
- [ ] 1.6 Shared Zod params schema in `packages/shared`.

## 2. Routes (REST, /v1, MCP)

- [ ] 2.1 REST `DELETE /settlements/:id` (controller, route); existing `DELETE /shared-expenses/:id` uses the updated service.
- [ ] 2.2 `/v1` `DELETE /v1/settlements/:id` (audit `settlement.delete`) and `DELETE /v1/shared-expenses/:id` (audit `sharedExpense.delete`), `write` scope; fix comment at `v1.groups.routes.ts:38`.
- [ ] 2.3 MCP `delete_settlement` and `delete_shared_expense` (`write`, `destructiveHint: true`, descriptions: notifies counterparty, never deletes transactions); fix comment at `tools.groups.controller.ts:100`.

## 3. Web

- [ ] 3.1 Verify the creditor receives approved rows via `debtInclude`; change `approvedSettlementRequests` only if not.
- [ ] 3.2 `deleteSettlement` and `deleteSharedExpense` clients and mutations.
- [ ] 3.3 `ConfirmDialog` on creditor approved rows and on owner `SharedExpenseDetail` (type-the-title); server errors shown, including the approval remaining-balance message.
- [ ] 3.4 `notificationTarget.ts` falls back to `/debts` when the target is gone; related tab tolerates a relation with no request.

## 4. Docs

- [ ] 4.1 `docs/DOMAIN_LOGIC.md`: direct settle rewrite, fix :128-129 and :224, delete rules, legacy limitations, net-worth note, known coupling (Odoo #202).
- [ ] 4.2 `docs/DATA_MODEL.md`: settlement row semantics and the applied predicate.
- [ ] 4.3 Sync deltas into `openspec/specs/` on archive.

## 5. Tests

- [ ] 5.1 Unit (`mockDeep`): predicate table, direct settle, approval messages, delete service (recompute, reopen, CAS 409, floor 409, artifact 409, non-creditor 404), expense delete with paid shares.
- [ ] 5.2 Cross-user isolation: debtor and stranger get 404 on settlement delete; non-owner gets 404 on expense delete.
- [ ] 5.3 Balance-untouched: both users' Transactions and TransactionRelations compared before and after settlement and expense delete (ids and counts); account balances unchanged.
- [ ] 5.4 Notifications: debtor and participants notified with `shared_expense_updated`; no new type; stale target opens `/debts`.
- [ ] 5.5 Concurrency (Docker): approve vs direct settle, delete vs delete, delete vs approve each yield 409 for the loser.
- [ ] 5.6 `/v1` audit names and read-key 403; MCP parity and hints; web dialogs and role-based buttons.
- [ ] 5.7 `npm run typecheck`, `npm run lint`, `npm run test`.
