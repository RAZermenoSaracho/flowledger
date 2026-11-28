## Context and verified root causes

Line references verified against `origin/razs_ai` (head at planning time).

- **R1.** `SharedExpense.transactionId` is required and `onDelete: Cascade` (`schema.prisma:459` field, `:466` relation). Deleting the original transaction cascades to `SharedExpense`, then `SharedExpenseParticipant` (`:485`), then `SettlementRequest` (relation to participant, `:512`).
- **R2.** `SharedExpense` stores only `title`, `totalAmount`, `status`. Type, currency, date, category and group exist only on the `Transaction`. Readers of `sharedExpense.transaction.*`: `debts/utils/debtDirection.ts:7,14`; `debts/services/create.service.ts:71`; `debts/services/update.service.ts:50-53` (type filter in `settleDebtDirectly`), `:99-114`, `:243`, `:332`, `:349`, `:416-420`, `:510`; `shared-expenses/utils/groupVisibility.ts:25-41`; `shared-expenses/utils/transactionVisibility.ts:10` (already null-tolerant); `reports/services/financialOverview.service.ts:144`; `transactions/services/read.service.ts:346,371` (Related tabs). Web: `SharedExpenseDetailPage.tsx:47` (`?? "USD"` fallback) and `:48`, `pages/Debts/utils/debtDisplay.ts:63`, `pages/Debts/hooks/useDebtSettlementWorkflow.ts:145-232`, `layout/utils/notificationTarget.ts:95-99`.
- **R3.** The only protection is `assertNoSettlementActivity` (`shared-expenses/utils/shareGuards.ts:26-36`; `hasSettlementActivity` `:20-24`). It blocks on `paidAmount > 0` or a pending or approved request and ignores acceptance, so an accepted unpaid share is destroyed silently, while a paid share leaves the owner stuck with "Settle or reverse them first", and no reversal exists.
- **R4.** Notification cleanup in `transactions/services/delete.service.ts:34-59` and `transactions/utils/sharedTransactionCleanup.ts:18-35` matches on metadata with no `userId` filter and deletes counterparties' notifications.
- **R5 (#198).** `SettlementRequest.debtorTransactionId` and `creditorTransactionId` are nullable, unique, `SetNull` (`:515-516`). Deleting a settlement transaction nulls the link; `paidAmount` and `status` are unchanged and both `TransactionRelation` rows cascade (`:450`). This already matches principle C. Missing: a marker (`settleDebtDirectly`, `debts/services/update.service.ts:45-126`, creates approved requests with null ids), the UI, and tests.
- **R6 (#199).** Group delete (`groups/services/delete.service.ts:21-24`, admin only, REST only) cascades Group to Category (`:327`); `Transaction.groupId`, `categoryId`, `expenseOffsetCategoryId` are `SetNull` (`:373-375`), so every member's transactions silently lose group and category. Group-category delete (`categories/services/delete.service.ts:5-8`; REST, `/v1`, MCP `delete_category` at `mcp/controllers/tools.writes.controller.ts:165-175`) silently uncategorizes other members' transactions. `SettlementRequest.*CategoryId` are plain strings and dangle. Personal categories are single-user and safe. Archive exists on all surfaces and is non-destructive; Delete sits next to Archive behind only `window.confirm`.
- **R7.** Ownership checks in the account, category and group deletes read and then act outside one transaction.

## Decisions

### D1. Referential strategy (proposed)

`SetNull` plus an explicit detach marker, with snapshot columns written at detach time only. Rejected: `Restrict` plus app-level detach (needs the same columns and more code); per-user hidden flags (leak deleted amounts into every balance and report query).

### D2. Migration (one Prisma migration, no backfill)

Attached rows need no snapshot, so existing records remain valid. On `SharedExpense`: `transactionId` nullable, `onDelete: SetNull`, still `@unique`; add `originType TransactionType?`, `originCurrency String?`, `originDate DateTime?`, `originGroupId String?` (no FK), `originCategoryId String?` (no FK), `originExpenseOffsetCategoryId String?` (no FK), `transactionDeletedAt DateTime?`. On `SettlementRequest`: `debtorTransactionDeletedAt`, `creditorTransactionDeletedAt` (`DateTime?`).

### D3. Read helper

One `sharedExpenseOrigin(sharedExpense)` util returns `{type, currency, date, groupId, categoryId, expenseOffsetCategoryId, name, deleted}`, from the transaction when attached, else from the snapshot. Every reader in R2, including `debtDirection`, uses it. The API exposes `originTransactionDeleted` and a nullable `transaction`; the web removes the `?? "USD"` fallback, shows the indicator and drops the dead link. The type filter in `settleDebtDirectly` becomes load by id and ownership, then `getDebtDirection`.

### D4. deleteTransaction (one service for REST, /v1, MCP), one `$transaction`

1. Load the transaction scoped by `userId` (404 otherwise).
2. If it is the original of a shared expense, write the snapshot and `transactionDeletedAt`.
3. If it is a settlement side, set that side's `*TransactionDeletedAt`.
4. Write the `TransactionCorrection` row (existing).
5. Delete notifications only where `userId` is the deleter (R4).
6. Delete the transaction; the database `SetNull` detaches it.

`assertNoSettlementActivity` is removed from this path only. Shares, requests, `paidAmount`, statuses and the counterparty's transactions are never touched. A repeat delete returns 404. A concurrent approve still works because it reads the snapshot; delete versus snapshot is covered by the single transaction.

### D5. Detached shared expense keeps working

Accepted shares stay owed. Pending requests can still be approved, creating the debtor and creditor transactions from the snapshot. Proposed shares stay visible and actionable (OD1). Re-sharing is impossible without a transaction; the owner creates a new one.

### D6. Notifications

No new notification types; existing counterparty notifications are kept. Links to a deleted transaction resolve to the shared-expense or debt view with the indicator (`notificationTarget.ts`). OD3 asks whether to notify.

### D7. #198

Markers from D2, the "Linked transaction deleted" indicator on settlement and debt views, the Related tab and the API (`debtorTransactionDeleted`, `creditorTransactionDeleted`). Rename the guard message that promises a reversal that does not exist.

### D8. #199 (no migration)

Delete group and delete group category become guarded inside one `$transaction`. If any `Transaction`, `ProviderImportedTransaction`, `SharedExpense` (`originGroupId`, `originCategoryId`, a clause that only exists once the #194 migration has landed) or `SettlementRequest` (`*CategoryId`) owned by another user references the group or its categories, refuse with 409 "Other members have records in this group. Archive it instead." The caller's own references keep today's behavior. Personal categories unchanged. UI: Archive primary (reuses `archiveGroup`/`archiveCategory`, REST, `/v1` and MCP `set_group_archived`/`set_category_archived`; no new archive code); Delete shown with the reason when blocked. MCP keeps no group delete. The ownership check moves into the same transaction (R7).

### D9. Five distinct operations (never equivalent)

| # | Operation | Meaning | Rule |
|---|---|---|---|
| 1 | Delete a personal transaction | Remove the caller's own ledger row | Always allowed for the owner; detaches, never cascades (D4) |
| 2 | Remove one's participation in a shared expense | Reject a proposed share (participant), or owner removes/unshares a participant | Participant: only while `proposed` (existing accept/reject). Owner: only while the share is proposed or rejected. An accepted share is an obligation and can only end through operation 4 |
| 3 | Delete a shared-expense record | Owner deletes the record (`DELETE /shared-expenses/:id`) | Only when every other share is `proposed` or `rejected` (OD2). Otherwise 409 |
| 4 | Reverse an accepted share or approved settlement | Undo an obligation or payment | Only through the two-party reversal (D10). Never part of 1 to 3 |
| 5 | Delete a group or category | Remove a shared container | 409 when others' records reference it; archive is primary (D8) |

Invariants (all rows, REST, `/v1` and MCP):

- I1. Deleting a transaction never deletes or mutates another user's transactions, payments, accepted shares, settlement history or balances. No cross-owner cascade exists after D2.
- I2. A paid settlement stays paid and shows "Linked transaction deleted".
- I3. A shared expense survives deletion of its origin transaction with a minimal snapshot (type, currency, date, group, category; no account, notes or tags) and shows "Original transaction deleted".
- I4. Accepted obligations never disappear automatically.
- I5. Settlement reversal is never part of transaction deletion.
- I6. User-facing errors never contain database ids and are never a generic 500; every expected refusal is a 400, 404 or 409 with an actionable message. Web, `/v1` and MCP call the same services and surface the same messages.

### D9a. Decisions resolved by the owner

- OD1: unaccepted (`proposed`) shares on a detached expense stay actionable (accept, reject); accepted ones stay owed.
- OD2: a shared expense can be deleted by its creator only when no other participant has an accepted, paid or settled stake, meaning all other shares are `proposed` or `rejected` with `paidAmount = 0` and no pending or approved request. Otherwise 409 "This shared expense has accepted or paid shares. Ask the participants to reverse them first." The same rule gates owner unshare and owner removal of a participant (op 2). Participants of a deletable expense are notified, as unshare already does. New guard `assertNoAcceptedStake` in `shareGuards.ts` replaces `assertNoSettlementActivity` on these paths.
- OD3: no counterparty notification when an origin or settlement transaction is deleted; the indicator is enough.
- OD4: block with 409 when other users' records reference the group or its categories; archive is the primary path; never cascade (D8).
- OD6: #198 is re-scoped from "share stays paid is a bug" to: paid stays paid, add the "Linked transaction deleted" indicator, leave other transactions untouched.

### D10. #197 reversal as an auditable two-party action (OD5, resolved)

Reuses the settlement request/approval pattern (`approveSettlement` compare-and-swap claims, `createNotifications`). Nothing changes until the counterparty approves.

- Model (one migration): `SettlementReversal { id, settlementRequestId, requestedByUserId, counterpartyUserId, amount (snapshot of the request amount), reason?, status (pending | approved | rejected | cancelled), createdAt, resolvedAt?, resolvedByUserId? }`; a partial unique index allows one pending reversal per settlement request. Add `SettlementStatus.reversed` and notification types `settlement_reversal_requested`, `settlement_reversal_approved`, `settlement_reversal_rejected`. The approved `SettlementReversal` row is the audit record (who requested, who approved, when, amount).
- Request: either party of an `approved` request creates a pending reversal (404 for anyone else). Rejecting a pending request is unchanged.
- Approve (counterparty only), one `$transaction` with compare-and-swap claims: claim reversal `pending` to `approved`; claim request `approved` to `reversed`; decrement `paidAmount` by the amount; recompute participant `status` (`paid` to `partial` or `pending`); re-open `SharedExpense.status`. Reject or cancel (requester) change only the reversal row.
- Settlement transactions are not touched. Each user keeps or deletes their own transaction (it then carries the D7 marker); the UI explains this and offers the user's own delete. No automatic offsetting entries (see Owner decision).
- Scope: REST, `/v1` and MCP in the same task (parity), plus web request/approve UI on the debt view. Depends on #198 markers and the `reversed` status in readers.
- Reversal of an accepted but unpaid share is not offered: the participant can ask the owner to withdraw it only through a future task; today an accepted unpaid share is simply an open debt.

## Operation by actor by state matrix

"Unchanged" always means the other user's rows and balances are byte-identical before and after. Balances move only for the actor's own accounts.

### Share and expense states (operations 1, 2, 3)

| Op | Actor | Share state | Persisted effect |
|---|---|---|---|
| 1 delete original | Owner | none | Transaction row deleted; no shared expense |
| 1 | Owner | proposed | Transaction deleted; expense detached with snapshot and `transactionDeletedAt`; share kept and actionable (OD1) |
| 1 | Owner | rejected | Detached; rejected share kept as history |
| 1 | Owner | accepted, unpaid | Detached; share still owed; debtor and creditor figures unchanged |
| 1 | Owner | accepted, partially paid (`partial`) | Detached; `paidAmount`, requests and settlement transactions unchanged |
| 1 | Owner | accepted, fully paid (`paid`) | Detached; share stays paid; settlements unchanged |
| 1 | Participant | any | A participant has no transaction on the original; their own settlement transaction follows the settlement rows below |
| 1 | Other user | any | 404, nothing changes |
| 2 reject share | Participant | proposed | `acceptance` becomes rejected; owner's transaction and other shares unchanged |
| 2 | Participant | accepted, partial or paid | 400 "This share is already accepted" (cannot be undone here); use op 4 |
| 2 | Participant | rejected | 400 already rejected |
| 2 remove or unshare | Owner | proposed or rejected | Participant row removed; others unchanged; participant notified |
| 2 | Owner | accepted, partial or paid | 409/400 actionable message; nothing changes |
| 3 delete expense | Owner | all others proposed or rejected | Expense, shares, owner-scoped notifications deleted; participants notified |
| 3 | Owner | any accepted, partial or paid | 409; nothing changes |
| 3 | Participant or other user | any | 404 |

### Settlement states (operations 1, 4)

| Op | Actor | Settlement state | Persisted effect |
|---|---|---|---|
| 1 delete a settlement transaction | Debtor | approved (with transactions) | Debtor row deleted; `debtorTransactionDeletedAt` set; status and `paidAmount` unchanged; creditor side unchanged |
| 1 | Creditor | approved | Mirror with `creditorTransactionDeletedAt` |
| 1 | Either, either order, or both | approved | Final state is order-independent; share stays paid |
| 1 | Debtor or creditor | pending | Pending requests have no transactions; nothing to delete |
| 1 | Unrelated | any | 404 |
| 1 delete original | Owner | pending request on accepted share | Detached; request stays pending and can still be approved from the snapshot |
| 1 delete original | Owner | approved | Detached; request approved; settlement transactions kept |
| 4 request reversal | Either party | approved | New `pending` `SettlementReversal`; all share, request and balance rows unchanged; counterparty notified |
| 4 | Either party | pending (request) | 400; use reject (creditor) instead |
| 4 | Either party | already reversed or reversal pending | 409 |
| 4 | Unrelated | any | 404 |
| 4 approve | Counterparty | pending reversal | Reversal `approved` with audit fields, request `reversed`, `paidAmount` decremented, share status and expense status recomputed; no transaction touched |
| 4 approve | Requester | pending reversal | 404 (only the counterparty can approve) |
| 4 reject | Counterparty | pending reversal | Reversal `rejected`; nothing else changes |
| 4 cancel | Requester | pending reversal | Reversal `cancelled`; nothing else changes |
| 4 approve | Counterparty | concurrent double approve or concurrent new payment | Compare-and-swap claim fails, 409, no partial writes |

### Groups and categories (operation 5)

| Actor | State | Persisted effect |
|---|---|---|
| Group admin | Others' records reference group or its categories | 409 "Other members have records in this group. Archive it instead."; nothing changes |
| Group admin | Only own records | Delete as today |
| Group admin | any | Archive or restore: non-destructive, reuses existing archive services |
| Non-admin | any | 403 or 404 as today |
| Category owner | Personal category | Delete as today (own transactions uncategorized) |
| Group admin | Group category referenced by others | 409; archive instead |

## Test matrix (all groups)

- Real Postgres via testcontainers with at least two real users (owner A, participant B) plus unrelated user C; unit tests use `mockDeep<PrismaClient>()`.
- All share states (proposed, accepted, rejected, partial, paid) and settlement states (pending, approved, rejected, reversal pending, reversed, direct-settle).
- Deletion in different orders (original first, settlement transactions first, debtor-first, creditor-first, both) with the same final state.
- Other-user 403 or 404 on every endpoint; repeat delete 404.
- Balances before and after: owner and participant account balances, `owedToMe`, `iOwe`, debts list, reports, notifications.
- Rollback: a forced failure inside each multi-write service leaves every row unchanged. Concurrency: delete versus approve, double approve, double reversal request.
- API/MCP parity: the same fixture through REST, `/v1` and MCP tools returns the same status and message.
- Frontend: msw tests for the "Original transaction deleted" and "Linked transaction deleted" indicators, no dead link, server error shown, delete-blocked with Archive offered, reversal request and approve.
- Persisted DB state asserted directly through Prisma after each action, not only response bodies. Error messages contain no ids.

## Slicing, dependency and migration order

| Odoo | Branch | Base | Migration | Scope |
|---|---|---|---|---|
| #194 | `razs/task-194` | plan commit | M1 | Groups 1 and 5 |
| #198 | `razs/task-198` | `razs/task-194` | none (columns are in M1) | Group 2 |
| #199 | `razs/task-199` | plan commit | none | Group 3; soft dependency on #194 only for the `originGroupId` clause |
| #197 | `razs/task-197` | `razs/task-198` | M2 | Group 4 |

Merge order: #194, then #198 and #199 in either order (rebase the later one), then #197. M1 holds all #194 and #198 columns so no two branches edit a migration. Overlaps that cannot be avoided: #194 and #198 both edit `transactions/services/delete.service.ts` and the debts readers/web (#198 stacks, so no conflict); #199 touches `groups`/`categories` delete services and adds one clause that reads M1 columns (added by whichever of #194/#199 merges second); #197 touches `shareGuards.ts`, `debts/services/update.service.ts` and web debts with #194/#198 (stacked).

## Planned migrations

- M1 (#194, also carries #198's columns): `SharedExpense.transactionId` nullable with `onDelete: SetNull`, `originType`, `originCurrency`, `originDate`, `originGroupId`, `originCategoryId`, `originExpenseOffsetCategoryId`, `transactionDeletedAt`; `SettlementRequest.debtorTransactionDeletedAt`, `creditorTransactionDeletedAt`. No backfill, no data reset.
- M2 (#197): `SettlementReversal` table and `ReversalStatus` enum, partial unique index on pending reversals, `SettlementStatus.reversed`, three `NotificationType` values.
- None for #199 or the Group 5 guard.

## Open decisions

**Resolved by the owner:** principles A to E, I1 to I6, OD1, OD2, OD3, OD4, OD5 (design above), OD6.

**Engineering decisions:** SetNull plus detach-time snapshot with no account or note data; `*DeletedAt` markers; user-scoped notification deletion; no MCP group delete; ownership checks inside the transaction; reuse existing archive services; reversal reuses the settlement approval pattern.

**Owner decision (would materially change another user's obligations):**
- Reversal approval reopens the debt: after the debtor and creditor consent, `paidAmount` drops and the debtor owes again. Consent is built in (the requester asked, the counterparty approved), so no one is changed unilaterally. Open question: should approval also create offsetting transactions in each party's own accounts? Recommended no: each user manages their own transactions, because creating a row in the requester's account at the counterparty's click would change the requester's balance without a new action by them.
- Whether a creditor may withdraw (not reverse) an accepted unpaid share is not offered here; it would remove the debtor's accepted obligation and needs its own decision.

Last-admin removal guard (found in #199): out of scope; a separate Odoo task should be proposed (not created here).

## Risks

Origin snapshot is read in several debt paths (tests cover direction, group and category defaults, settlement creation on detached expenses). `transaction` becoming nullable makes the compiler list every read site. Reverting M1 requires no detached rows (an owner-approved test-data reset under the pre-production policy). M2 enum additions are not reversible without recreating the type; also requires an owner-approved reset if rolled back after use.
