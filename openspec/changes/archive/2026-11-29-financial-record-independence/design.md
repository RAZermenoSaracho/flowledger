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

`SetNull`; `transactionId IS NULL` is the detach marker (no separate timestamp; display may use the existing `TransactionCorrection` row). Snapshot columns are written at detach time only. Rejected: `Restrict` plus app-level detach (needs the same columns and more code); per-user hidden flags (leak deleted amounts into every balance and report query).

### D2. Migration (one Prisma migration, no backfill)

Attached rows need no snapshot, so existing records remain valid. On `SharedExpense`: `transactionId` nullable, `onDelete: SetNull`, still `@unique`; add only columns with a named reader: `originType TransactionType?` (debt direction, `debtDirection.ts`), `originCurrency String?` (every money display; replaces the `?? "USD"` fallback), `originGroupId String?` (no FK; `groupVisibility`, the #199 clause), `originCategoryId String?` (no FK; the #199 clause and the display name). Added later (follow-up to #194, new migration `20261129120000_shared_expense_origin_deleted_at`): `originTransactionDeletedAt DateTime?`, written by the delete service in the same Serializable transaction as the detach, read through `sharedExpenseOrigin().deletedAt` and shown beside the "Original transaction deleted" indicator. It is not group-derived, so it needs no redaction beyond the expense itself being visible; no backfill, rows detached earlier keep `null` and the UI omits the date. `transactionId IS NULL` stays the detached marker. Dropped: `originDate` (no reader found; detached display uses `SharedExpense.createdAt`; task 1.2 re-adds it only if a named reader appears), `originExpenseOffsetCategoryId` (the debts approve flow reads it from the request body, not the origin).

On `SettlementRequest`: one positive marker `linkedTransactionDeletedAt DateTime?`, written by the transaction delete service in the same transaction that nulls the settlement's FK. The indicator reads it; which side was deleted is derivable from which FK is now null. A null id alone is ambiguous (direct-settle rows have null ids from the start), so it is never used as the marker. No backfill and no `directSettle` column: existing rows, including existing direct settlements, have it null and correctly show no indicator.

### D3. Read helper

One `sharedExpenseOrigin(sharedExpense)` util returns `{type, currency, groupId, categoryId, deleted}`, from the transaction when attached, else from the snapshot. Every reader in R2, including `debtDirection`, uses it, and it is the single read path. It applies `redactGroupForNonMembers` (extending `groupVisibility.ts`) so `groupId`, any group-derived field and the group and category names are returned only to users entitled to see them (group members); a participant outside the group gets null, never the snapshot ids. Category names for `originCategoryId` resolve only for the category's owner or group members. The API exposes `originTransactionDeleted` and a nullable `transaction`; the web removes the `?? "USD"` fallback, shows the indicator and drops the dead link. The type filter in `settleDebtDirectly` becomes load by id and ownership, then `getDebtDirection`.

### D4. deleteTransaction (one service for REST, /v1, MCP), one `$transaction`

1. Load the transaction scoped by `userId` (404 otherwise).
2. If it is the original of a shared expense, write the snapshot columns.
3. If it is a settlement side, set `linkedTransactionDeletedAt` on the request (first deletion time kept if already set) and let `SetNull` null the FK, in this same `$transaction`.
4. Write the `TransactionCorrection` row (existing).
5. Delete notifications only where `userId` is the deleter (R4).
6. Delete the transaction; the database `SetNull` detaches it.

Isolation: one default (READ COMMITTED) `$transaction`; the snapshot write and the delete are the same statement group, and the `SetNull` detach is executed by the database in the delete, so a concurrent approve either runs before (sees the transaction) or after (reads the snapshot). `assertNoSettlementActivity` is removed from this path only. Shares, requests, `paidAmount`, statuses and the counterparty's transactions are never touched. A repeat delete returns 404. A concurrent approve still works because it reads the snapshot; delete versus snapshot is covered by the single transaction.

### D5. Detached shared expense keeps working

Accepted shares stay owed. Pending requests can still be approved, creating the debtor and creditor transactions from the snapshot. Proposed shares stay visible and actionable (OD1). Re-sharing is impossible without a transaction; the owner creates a new one.

### D6. Notifications

No new notification types; existing counterparty notifications are kept. Links to a deleted transaction resolve to the shared-expense or debt view with the indicator (`notificationTarget.ts`). OD3 asks whether to notify.

### D7. #198

Markers from D2, the "Linked transaction deleted" indicator on settlement and debt views, the Related tab and the API (`debtorTransactionDeleted`, `creditorTransactionDeleted`). Rename the guard message that promises a reversal that does not exist.

### D8. #199 (no migration)

Delete group and delete group category become guarded inside one `$transaction`. If any `Transaction`, `ProviderImportedTransaction`, `SharedExpense` (`originGroupId`, `originCategoryId`; the clause is added by #194 together with the columns, so #199 does not depend on M1) or `SettlementRequest` (`*CategoryId`) owned by another user references the group or its categories, refuse with 409 "Other members have records in this group. Archive it instead." The caller's own references keep today's behavior. Personal categories unchanged. UI: Archive primary (reuses `archiveGroup`/`archiveCategory`, REST, `/v1` and MCP `set_group_archived`/`set_category_archived`; no new archive code); Delete shown with the reason when blocked. MCP keeps no group delete. The ownership check moves into the same transaction (R7), run at Serializable isolation with `mapSerializationConflict` (P2034 to 409), the existing pattern in `accounts/utils/serializationConflict.ts`, so a concurrent create of a referencing record cannot slip past the count.

### D9. Five distinct operations (never equivalent)

| # | Operation | Meaning | Rule |
|---|---|---|---|
| 1 | Delete a personal transaction | Remove the caller's own ledger row | Always allowed for the owner; detaches, never cascades (D4) |
| 2 | Remove one's participation in a shared expense | Reject a proposed share (participant), or owner removes/unshares a participant | Participant: only while `proposed` (existing accept/reject). Owner: only while the share is proposed or rejected. An accepted share is an obligation and can only end through operation 4 |
| 3 | Delete a shared-expense record | Owner deletes the record (`DELETE /shared-expenses/:id`) | Only when every other share is `proposed` or `rejected` (OD2). Otherwise 409 |
| 4 | Reverse an accepted share or approved settlement | Undo an obligation or payment | Only through the two-party reversal (D10). Never part of 1 to 3 |
| 5 | Delete a group or category | Remove a shared container | 409 when others' records reference it; archive is primary (D8) |

Invariants (all rows, REST, `/v1` and MCP):

- I1. Deleting a transaction, group or category never deletes or mutates another user's transactions, payments, accepted shares, settlement history or balances. No cross-owner cascade exists from these deletes after D2. User-deletion cascades (`SharedExpense.owner` and `SettlementRequest` debtor/creditor `onDelete: Cascade`) are latent, out of scope here, and no user-delete service exists today; a future one needs its own plan.
- I2. A paid settlement stays paid and shows "Linked transaction deleted".
- I3. A shared expense survives deletion of its origin transaction with a minimal snapshot (type, currency, date, group, category; no account, notes or tags) and shows "Original transaction deleted".
- I4. Accepted obligations never disappear automatically.
- I5. Settlement reversal is never part of transaction deletion.
- I6. User-facing errors never contain database ids and are never a generic 500; every expected refusal is a 400, 404 or 409 with an actionable message. Web, `/v1` and MCP call the same services and surface the same messages.

### D9a. Decisions resolved by the owner

- OD1: unaccepted (`proposed`) shares on a detached expense stay actionable (accept, reject); accepted ones stay owed.
- OD2: a shared expense can be deleted by its creator only when no other participant has an accepted, paid or settled stake, meaning all other shares are `proposed` or `rejected` with `paidAmount = 0` and no pending or approved request. Otherwise 409 "This shared expense has accepted or paid shares. Ask the participants to reverse them first." The same rule gates owner unshare and owner removal of a participant (op 2). Participants of a deletable expense are notified, as unshare already does. `hasSettlementActivity` / `assertNoSettlementActivity` in `shareGuards.ts` are extended with an `acceptance === "accepted"` check (no new helper); the delete path maps the refusal to 409. Atomicity: delete, owner unshare and owner remove-participant each run guard and write in one Serializable `$transaction` (existing pattern from `debts/create.service.ts` and `accounts/services/update.service.ts`, P2034 mapped to 409 "Please retry") so a concurrent accept or payment cannot slip between check and write. `deleteSharedExpense`, `updateSharedExpense` (participant removal) and the transaction unshare path in `transactions/services/update.service.ts` each use it. The accept/reject path (`respondToShare`) already claims `acceptance: proposed` with `updateMany`, so a lost race returns the existing 400.
- OD3: no counterparty notification when an origin or settlement transaction is deleted; the indicator is enough.
- OD4: block with 409 when other users' records reference the group or its categories; archive is the primary path; never cascade (D8).
- OD6: #198 is re-scoped from "share stays paid is a bug" to: paid stays paid, add the "Linked transaction deleted" indicator, leave other transactions untouched.

### D10. #197 reversal as an auditable two-party action (blocked on owner decisions)

Reuses the settlement request/approval pattern (`approveSettlement` compare-and-swap claims, `createNotifications`). Nothing changes until the counterparty approves. Implementation is blocked until the owner picks option (a) or (b) and answers the offsetting question below.

- Request: either party of an `approved` request creates a pending reversal (404 for anyone else). The counterparty is derivable (the other of `debtorUserId` and `creditorUserId`), so no counterparty column.
- Approve (counterparty only): one Serializable `$transaction` (P2034 to 409) with compare-and-swap claims: claim the reversal `pending` to `approved`; claim the request `approved` to `reversed`; decrement `paidAmount` with a claim `updateMany where paidAmount = <value read>` (CAS on `paidAmount`, so a concurrent payment or second reversal loses with 409); recompute participant `status` (`paid` to `partial` or `pending`); re-open `SharedExpense.status`. Reject withdraws nothing else.
- Settlement transactions are not touched. Each user keeps or deletes their own (`linkedTransactionDeletedAt` then shows "Linked transaction deleted"); no automatic offsetting entries.
- REST, `/v1` and MCP in the same task (parity), plus web request/approve UI. Depends on #198 and the `reversed` status in readers.
- Reversal of an accepted but unpaid share is not offered.

**Owner decision (storage).** Statuses are only `pending | approved | rejected` for a reversal row (no `cancelled`; the requester's withdrawal is out of scope).
- (a) `SettlementReversal { id, settlementRequestId, requestedByUserId, amount, reason?, status, createdAt, resolvedAt?, resolvedByUserId? }` plus partial unique index for one pending per request, `SettlementStatus.reversed`, three notification types. Keeps history of rejected and repeated attempts. More tables and joins.
- (b) Columns on `SettlementRequest`: `reversalRequestedAt/ById`, `reversedAt/ById`, plus `SettlementStatus.reversed` and the notification types. Smallest; the audit is the approved row itself; a rejected attempt just clears the request columns (no attempt history, only the notification trail).
- Recommendation: (b), the smallest design that satisfies "who reversed what and when". Choose (a) only if rejected-attempt history is a requirement.

**Owner decision (offsetting entries).** Should approval also create offsetting transactions in each party's own accounts? Recommended no: it would create rows in the requester's account on the counterparty's click.

## Operation by actor by state matrix

"Unchanged" always means the other user's rows and balances are byte-identical before and after. Balances move only for the actor's own accounts.

### Share and expense states (operations 1, 2, 3)

| Op | Actor | Share state | Persisted effect |
|---|---|---|---|
| 1 delete original | Owner | none | Transaction row deleted; no shared expense |
| 1 | Owner | proposed | Transaction deleted; expense detached with snapshot (`transactionId` null); share kept and actionable (OD1) |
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
| 1 delete a settlement transaction | Debtor | approved (with transactions) | Debtor row deleted; `debtorTransactionId` becomes null and `linkedTransactionDeletedAt` is set; status and `paidAmount` unchanged; creditor side unchanged |
| 1 | Creditor | approved | Mirror: `creditorTransactionId` null and `linkedTransactionDeletedAt` set |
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
| 4 approve | Counterparty | concurrent double approve or concurrent new payment | Compare-and-swap claim fails, 409, no partial writes |

### Edge-case rows (each needs persisted-state assertions and a test)

| Scenario | Actor | Persisted effect |
|---|---|---|
| Debtor deletes their own payment transaction while the share is `partial` | Debtor | Row deleted, request FK null (indicator); `paidAmount`, share status and the creditor's rows unchanged; share stays `partial`, remainder still owed |
| Group archived, or a member leaves or is removed, while a share on a detached expense is `proposed` | Admin or member | Accept and approve keep working from the snapshot; `originGroupId` is redacted for anyone no longer a member (D3); archived-group group-category use falls back to the snapshot default and never 500s; no group data leaks to the departed member; if the snapshot category can no longer be resolved for that user, the default category is used |
| Owner's original is deleted while a reversal is pending | Owner | Detach only; reversal stays pending and can still be approved or rejected; no reversal state changes |
| Owner edits a detached expense | Owner | Edits needing `transaction.*` (type, amount, currency) return 409 "The original transaction was deleted; this shared expense can no longer be edited."; title and participant changes follow the OD2 guard and work from the snapshot |
| Reversal when one settlement transaction is already deleted | Either party | Allowed; reversal never reads or writes transactions; the surviving transaction stays; the deleted side keeps its indicator |
| User is both debtor and creditor in the same group (two expenses, opposite directions) | Same user | Per-request side from `debtorUserId`/`creditorUserId` per row; deleting one side of one settlement marks only that row; reversal approve authorizes by the request's counterparty, so the same user cannot approve their own request even if they hold both roles elsewhere |
| Delete a Syncfy-imported transaction | Owner | Transaction deleted; the `ProviderImportedTransaction` link follows the existing rule (`transactionId` is set to null, status unchanged, unique provider id kept) so re-import neither resurrects nor duplicates; the shared expense detaches as usual. Verified in an integration test with a stubbed provider batch |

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
- Rollback (forced failure leaves every row unchanged) for: `transactions/services/delete.service.ts`, `shared-expenses/services/delete.service.ts`, `shared-expenses/services/update.service.ts` (unshare, remove participant), `debts/services/update.service.ts` (`approveSettlement`, `settleDebtDirectly`, reversal approve), `groups/services/delete.service.ts` and `categories/services/delete.service.ts`.
- Concurrency: transaction delete versus concurrent approve; shared-expense delete versus concurrent accept; owner unshare versus concurrent accept; double approve; double reversal request; reversal approve versus concurrent payment (the `paidAmount` CAS). Each asserts one winner, 409 or the existing 400 for the loser, and no partial writes.
- Marker: a pre-existing or new direct-settle request (null ids, `linkedTransactionDeletedAt` null) shows no indicator; deleting a settlement transaction sets the marker in the same transaction as the FK null (rollback test included).
- Redaction: participant C outside the group sees null group and group-derived fields, and no category or group names, on a detached expense; members still see them.
- API/MCP parity: the same fixture through REST, `/v1` and MCP tools returns the same status and message.
- Frontend: msw tests for the "Original transaction deleted" and "Linked transaction deleted" indicators, no dead link, server error shown, delete-blocked with Archive offered, reversal request and approve.
- Persisted DB state asserted directly through Prisma after each action, not only response bodies. Error messages contain no ids.

## Slicing, dependency and migration order

| Odoo | Branch | Base | Migration | Scope |
|---|---|---|---|---|
| #194 | `razs/task-194` | plan commit | M1 | Groups 1 and 5 |
| #198 | `razs/task-198` | `razs/task-194` | none (columns are in M1) | Group 2 |
| #199 | `razs/task-199` | plan commit | none | Group 3; independent |
| #197 | `razs/task-197` | `razs/task-198` | M2 | Group 4 (blocked on owner decisions) |

Merge order: #194, then #198 and #199 in either order (rebase the later one), then #197. M1 holds all #194 and #198 columns so no two branches edit a migration. #194 also adds the `originGroupId`/`originCategoryId` clause used by #199, so #199 has no dependency on M1 columns and can merge first or second. Overlaps that cannot be avoided: #194 and #198 both edit `transactions/services/delete.service.ts` and the debts readers/web (#198 stacks, so no conflict); #199 touches only `groups`/`categories` delete services (its SharedExpense origin clause lives in #194); #197 touches `shareGuards.ts`, `debts/services/update.service.ts` and web debts with #194/#198 (stacked).

## Planned migrations

- M1 (#194, also carries #198's column): `SharedExpense.transactionId` nullable with `onDelete: SetNull`, `originType`, `originCurrency`, `originGroupId`, `originCategoryId`; `SettlementRequest.linkedTransactionDeletedAt`. A follow-up migration adds `SharedExpense.originTransactionDeletedAt`. No backfill, no data reset. Rollback of M1 is a code revert only: restoring `NOT NULL` on `SharedExpense.transactionId` fails once detached rows exist.
- M2 (#197): option (a) `SettlementReversal` table, `ReversalStatus` enum, partial unique index; or option (b) four `SettlementRequest` columns; both add `SettlementStatus.reversed` and three `NotificationType` values.
- None for #199 or the OD2 guard.

## Open decisions

**Resolved by the owner:** principles A to E, I1 to I6, OD1, OD2, OD3, OD4, OD5 (design above), OD6.

**Engineering decisions:** SetNull plus detach-time snapshot with no account or note data; the `transactionId IS NULL` marker for shared expenses and `linkedTransactionDeletedAt` for settlements; user-scoped notification deletion; no MCP group delete; ownership checks inside the transaction; reuse existing archive services; reversal reuses the settlement approval pattern.

**Owner decision (would materially change another user's obligations):**
- Reversal approval reopens the debt: after the debtor and creditor consent, `paidAmount` drops and the debtor owes again. Consent is built in (the requester asked, the counterparty approved), so no one is changed unilaterally. Open question: should approval also create offsetting transactions in each party's own accounts? Recommended no: each user manages their own transactions, because creating a row in the requester's account at the counterparty's click would change the requester's balance without a new action by them.
- Whether a creditor may withdraw (not reverse) an accepted unpaid share is not offered here; it would remove the debtor's accepted obligation and needs its own decision.

Last-admin removal guard (found in #199): out of scope; already tracked as Odoo #156.

## Risks

Origin snapshot is read in several debt paths (tests cover direction, group and category defaults, settlement creation on detached expenses). `transaction` becoming nullable makes the compiler list every read site. Reverting M1 requires no detached rows (an owner-approved test-data reset under the pre-production policy). M2 enum additions are not reversible without recreating the type; also requires an owner-approved reset if rolled back after use.
