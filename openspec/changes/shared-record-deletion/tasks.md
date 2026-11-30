Nothing is implemented until the owner approves the plan and the owner decisions in design.md.

## 1. Direct settle and predicate

- [ ] 1.1 `debts/utils/settlementApplied.ts` with `isAppliedSettlement` and its table test.
- [ ] 1.2 `settleDebtDirectly`: insert the approved row with null account, category and transaction ids in the `paidAmount` CAS transaction; remove the pending-flip; keep the debtor notification.
- [ ] 1.3 Approval 400 messages state the remaining balance, with a distinct text for outstanding 0; tests for pending-after-direct-settle and two partial pendings.

## 2. Delete settlement

- [ ] 2.1 Shared params schema; `debts/services/delete.service.ts` per design D5; controller; `DELETE /settlements/:id` in `debts.routes.ts`.
- [ ] 2.2 `/v1` `DELETE /v1/settlements/:id` (audit `settlement.delete`, `write`); MCP `delete_settlement` (`destructiveHint: true`).

## 3. Delete shared expense

- [ ] 3.1 `shared-expenses/services/delete.service.ts` drops `assertNoSettlementActivity` (Serializable); `removeSharedExpense` guard lifted for unshare (owner decision 1), kept for participant removal; notification message carries counts.
- [ ] 3.2 `/v1` `DELETE /v1/shared-expenses/:id` (audit `sharedExpense.delete`); MCP `delete_shared_expense`; fix comments at `v1.groups.routes.ts:38` and `tools.groups.controller.ts:100`.

## 4. Specs and docs

- [ ] 4.1 `docs/DOMAIN_LOGIC.md`: rewrite direct settle, fix :128-129 and :224 (it wrongly says direct settle cancels pending requests), delete rules, legacy limitations, net-worth note, known coupling (D9).
- [ ] 4.2 `docs/DATA_MODEL.md`: settlement row semantics and the applied predicate.
- [ ] 4.3 Sync the deltas into `openspec/specs/` on archive.

## 5. Web

- [ ] 5.1 Verify the creditor receives approved rows through `debtInclude`; change `approvedSettlementRequests` only if not.
- [ ] 5.2 `deleteSettlement` and `deleteSharedExpense` clients and mutations; `ConfirmDialog` on creditor approved rows and on owner `SharedExpenseDetail` (type-the-title); server messages shown.
- [ ] 5.3 `notificationTarget.ts` falls back to `/debts` when the target is gone; related tab tolerates a relation with no request.

## 6. Tests

- [ ] 6.1 Unit, integration, concurrency, `/v1` audit, MCP parity and web tests as listed in design.md.
- [ ] 6.2 `npm run typecheck`, `npm run lint`, `npm run test`.
