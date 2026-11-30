Groups 1 and 2 share one migration file if implemented together. Group 3 is independent. Group 4 is blocked. Nothing here is implemented until the owner approves the plan and the OD items they affect.

## Odoo mapping and order

Group 1 and Group 5 = #194 (`razs/task-194`, migration M1); Group 2 = #198 (`razs/task-198`, stacked on #194, no migration); Group 3 = #199 (`razs/task-199`, off the plan commit, no migration, independent of M1); Group 4 = #197 (`razs/task-197`, stacked on #198, migration M2, blocked on the storage and offsetting owner decisions in design.md D10). Merge order: #194, #198 and #199, then #197. Test matrix and overlaps: design.md.

## Group 1. #194 Original transaction delete

Scope: principles A, B, D. Depends on: nothing.

- [x] 1.1 Prisma: `SharedExpense.transactionId String? @unique`, `onDelete: SetNull`; add only `originType`, `originCurrency`, `originGroupId`, `originCategoryId` (design D2; no `transactionDeletedAt`, `originDate` or `originExpenseOffsetCategoryId`). One migration, no raw SQL, no backfill. Update `docs/DATA_MODEL.md`.
- [x] 1.2 `shared-expenses/utils/sharedExpenseOrigin.ts` helper and tests; replace every reader listed in design.md R2 (API and web); remove the `?? "USD"` fallback; fix compile errors from the nullable relation.
- [x] 1.3 `transactions/services/delete.service.ts` per design D4; drop `assertNoSettlementActivity` from this path; scope notification deletion by `userId` there and in `transactions/utils/sharedTransactionCleanup.ts`.
- [x] 1.4 API fields `originTransactionDeleted`; web indicator, no dead transaction link, notification targets resolve to the debt view; confirmation copy; show server errors on delete; update `delete_transaction` MCP description.
- [x] 1.5 Rename the guard message in `shareGuards.ts` (no more "Settle or reverse them first" unless reversal exists; no ids in any message).
- [x] 1.6 Add `SettlementRequest.linkedTransactionDeletedAt DateTime?` to the same migration (no backfill) so #198 needs none. Add the #199 `originGroupId`/`originCategoryId` clause helper here.
- [x] 1.7 `sharedExpenseOrigin()` is the single read path with group redaction (extend `groupVisibility.redactGroupForNonMembers`); test with participant C outside the group.
- [x] 1.9 Add `SharedExpense.originTransactionDeletedAt DateTime?` in a new additive migration (`20261129120000_shared_expense_origin_deleted_at`, no backfill); set it in `delete.service.ts` with the detach; expose it via `sharedExpenseOrigin().deletedAt` and the shared expense payload; Participants tab shows "Original transaction deleted" plus the formatted time (no date when null) instead of the `/transactions/null` link; no web surface builds a transaction URL from a null id.
- [x] 1.8 Edge-case rows in design.md (detached edit 409, archived group or departed member on a proposed share, Syncfy-imported delete, pending reversal).

Acceptance (staging): with disposable users A and B, deleting A's original transaction in each matrix row returns 204; B's debt, share, paid amount, settlements, transactions and notifications are unchanged; both see "Original transaction deleted"; a pending request can still be approved; B deleting A's id returns 404; a repeat returns 404.

Tests: unit (`mockDeep<PrismaClient>`) for delete service rows (no shares, proposed, rejected, accepted, pending, partial, settled), helper, debts readers, notification scoping, rollback on failure. Two-user integration on REST, `/v1` and MCP, including concurrent delete and approve; update the tests listed in design.md.

Staging verification: disposable users only, no production data. Rollback: code revert is safe; reverting the migration requires that no detached rows exist (owner-approved test-data reset under the pre-production policy).

## Group 2. #198 Settlement transaction markers

Scope: principle C. Depends on: #194 (M1 already holds the columns); branch stacked on `razs/task-194`.

- [x] 2.1 Write `linkedTransactionDeletedAt` in `transactions/services/delete.service.ts` in the same transaction as the FK null; expose `debtorTransactionDeleted`/`creditorTransactionDeleted` (marker set and that side's FK null); tests assert pre-existing direct-settle rows show no indicator. Reword the guard message that promises a reversal (OD6: paid stays paid).
- [x] 2.2 Expose derived `debtorTransactionDeleted` and `creditorTransactionDeleted`; "Linked transaction deleted" in settlement and debt views and the Related tab; direct-settle requests never show it.
- [x] 2.3 Tests for the previously untested path.

Acceptance (staging): deleting either settlement transaction, in either order, leaves status approved and share paid with the matching indicator and the other side untouched; a direct-settle request shows no indicator.

Tests: unit for markers; two-user integration on REST, `/v1`, MCP for debtor-first, creditor-first, both, and unrelated user (404). Rollback: as Group 1.

## Group 3. #199 Group and category delete guards

Scope: principle D. Depends on: nothing; no migration. Decision: OD4.

- [x] 3.1 `groups/services/delete.service.ts` and `categories/services/delete.service.ts`: in one `$transaction`, check ownership and admin, then count other users' references (Transaction, ProviderImportedTransaction, SharedExpense origin ids, SettlementRequest category ids); throw 409 with the Archive message; otherwise delete.
- [x] 3.2 Web: Archive primary; Delete shows the reason when blocked. MCP keeps no group delete; `delete_category` description updated.

Acceptance (staging): with a second member holding a transaction in the group, delete group and delete group category return 409 and nothing changes; archive works; own-only group deletes as before; personal category delete unchanged.

Tests: unit for the guard with each reference type; two-user integration on REST, `/v1`, MCP. Rollback: code revert only.

## Group 4. #197 Settlement reversal (two-party, auditable)

Scope: operation 4, design D10. Depends on: #198 (markers) and #194; branch `razs/task-197` stacked on `razs/task-198`. Migration M2. Decision OD5 resolved; see "Owner decision" in design.md for the one open sub-decision (offsetting entries, recommended none).

- [ ] (Deferred to Odoo #197, not part of #194, #198 or #199) 4.1 Prisma M2 per the owner's choice of option (a) `SettlementReversal` or (b) `SettlementRequest` columns, plus `SettlementStatus.reversed` and three notification types. Update `docs/DATA_MODEL.md` and `docs/DOMAIN_LOGIC.md`.
- [ ] (Deferred to Odoo #197, not part of #194, #198 or #199) 4.2 `debts` services: request (either party of an approved request), approve (counterparty only; Serializable transaction; compare-and-swap on reversal, request and `paidAmount`, `paidAmount` decrement, status recompute, expense status), reject; reuse `approveSettlement` claim helpers; notifications. No transaction is touched.
- [ ] (Deferred to Odoo #197, not part of #194, #198 or #199) 4.3 Shared Zod schemas, REST routes, `/v1` routes, MCP tools (`request_settlement_reversal` and respond), parity.
- [ ] (Deferred to Odoo #197, not part of #194, #198 or #199) 4.4 Web: request/approve/reject on the debt view; "Settlement reversed" status; hint to adjust one's own transaction.

Acceptance (staging): request creates only a pending row; approval restores `paidAmount` and status on both sides consistently with an audit row; requester cannot approve own request (404); unrelated user 404; concurrent double approve gives one success and one 409; after reversal the debt shows as owed again and the original transaction delete still succeeds.

Tests: per design.md test matrix (all settlement and reversal states, rollback, concurrency, parity, frontend, DB state). Rollback: M2 enum additions need an owner-approved test-data reset to revert.

## Group 5. #194 Direct shared-expense delete and unshare (OD2, resolved)

Scope: operations 2 and 3. Depends on: nothing beyond Group 1; delivered on `razs/task-194` as a second commit.

- [x] 5.1 Extend `hasSettlementActivity`/`assertNoSettlementActivity` in `shareGuards.ts` with an acceptance check (no new helper), each path in one Serializable transaction with P2034 mapped to 409; `DELETE /shared-expenses/:id` returns 409 unless all other shares are proposed or rejected with no payment or request; owner unshare and owner removal of a participant use the same guard; participants of a deletable expense are notified; same on REST, `/v1` and MCP; participant reject of an accepted share keeps returning the existing 400.
- [x] 5.2 Tests (including delete versus concurrent accept, unshare versus concurrent accept): every share state in the matrix, other-user 404, rollback, no ids in messages.
- [x] 5.3 Replace the obsolete cascade wording in the web transaction delete confirmation (list and detail) with the accurate preserved-records dialog; focused tests per entry point.

## Verification

- [x] `npm run typecheck`, `npm run lint`, `npm run test`; integration tests with the Docker VM; `npx openspec validate financial-record-independence --strict` (validation re-run at archive time; code checks ran before each merge).
