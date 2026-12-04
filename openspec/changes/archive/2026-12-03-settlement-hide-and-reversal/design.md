Paths are under `apps/api/src/modules` unless noted. Line numbers are deliberately omitted. Status: DRAFT for owner approval.

## Context

- `debts/services/delete.service.ts` (from `shared-record-deletion`) hard-deletes an applied settlement, lowers `paidAmount`, reopens the expense and notifies the debtor. The owner rejects that behavior.
- Approval (`debts/services/update.service.ts` + `settlementPlan.service.ts`, #202) creates a debtor expense and a creditor income `Transaction`, a `settlement_payment` `TransactionRelation` pair, and sets `debtorTransactionId` / `creditorTransactionId` (`@unique`, `SetNull`) on the request. Direct settle writes an approved row with null accounts and ids.
- `transactions/services/delete.service.ts` is a hard delete inside `runSerializable`: it writes `TransactionCorrection(delete)`, sets `linkedTransactionDeletedAt` on a referencing request and detaches a linked shared expense. Edits write `TransactionCorrection(update)` rows.
- `isAppliedSettlement` / `appliedSettlementWhere` (`debts/utils/settlementApplied.ts`) already exclude any status other than `approved`, so a `reversed` row is automatically "not applied".
- Share edit guards (`shared-expenses/utils/shareGuards.ts`) derive from participant `status`, `paidAmount` and pending requests, not from request rows, so a restored `paidAmount` makes a reversed share editable again with no guard change.
- Permission architecture: web uses the session JWT (`requireAuth`); `/v1` uses `requireCredential` (API key `fl_` or OAuth `flo_`) plus `requireScope("read" | "write")` per route and `auditV1Write(op)`; MCP verifies the same credential kinds in `utils/tokenVerifier.ts`, registers the 25 read tools always and the write tools only when `auth.scopes` has `write`, and every write handler goes through `runWrite(auth, op, resourceId, action)` which re-checks `write`, audits `mcp.<tool>` and maps `HttpError`. The acting user is always `auth.extra.userId`; services scope every query by that user (ownership in the Prisma `where`). Approve, reject and the plan load requests with `creditorUserId: userId` in the `where` (`debts/services/settlementPlan.service.ts:59` and `:82`, `debts/services/update.service.ts` `rejectSettlement` claim and its re-read), so a debtor credential calling approve or reject gets 404 today. The parity work reuses all of this: no new auth path.

## Decisions

### D1. Hide (per user)
`hiddenByDebtorAt`, `hiddenByCreditorAt` (nullable `DateTime`) on `SettlementRequest`. New `debts/services/hide.service.ts` (the existing `delete.service.ts` is replaced, keeping the controller, REST/`/v1` route and MCP tool names; audit op names `settlement.delete` and `mcp.delete_settlement` stay for log continuity).

One `runSerializable`: `findFirst({ id, OR: [{ debtorUserId: userId }, { creditorUserId: userId }] })` else 404; 409 when status is `pending` (reject or let it be decided) or when an open reversal exists; otherwise `updateMany` setting only the caller's column where it is still null (idempotent: a repeat returns the current debt and changes nothing). The caller's side is derived from the row, never from input. `paidAmount`, status, transactions, relations and balances are not read for writing, and no notification is created. Applies to `approved`, `rejected` and `reversed` rows, which includes legacy never-applied approved rows (hiding is harmless, so the old 409 disappears).

Hide never affects the related-transactions tab of a transaction (`transactions/read.service.ts` derives it from the request chain): a hidden settlement still explains the ledger entry it produced. Documented, not an owner decision.

### D2. Visibility filter at the projection boundary
New util `debts/utils/settlementVisibility.ts`: `withoutHiddenSettlements(debt, viewerUserId)` removes rows the viewer hid and deletes both `hiddenBy*At` fields from every row (hiding is unobservable, own or counterparty's). It runs AFTER `balanceDebt` and after the privacy projection, and NEVER inside `withSettlementPrivacy`'s recursion (that function recurses over arbitrary shapes and must stay a pure field stripper). Every service that returns settlement rows calls the pair `withoutHiddenSettlements` then `withSettlementPrivacy` through one helper `projectDebtForViewer(debt, viewerUserId)`; a unit test greps that no service calls `withSettlementPrivacy` without it. `listDebts` applies the same predicate in its `approvedSettlementRequests` query (`where` fragment `visibleToWhere(userId)`) because that list is a separate query. Pending-total math reads only pending rows and is unaffected. History includes `reversed` rows (they are not filtered by status anywhere).

### D3. Reversal request makes the row visible
The request service clears BOTH `hiddenBy*At` on the settlement in the same transaction (requester's must be cleared so they can act; the counterparty's so a pending decision cannot be buried). Hide is then 409 while the attempt is open (D1). After resolution each party may hide again.

### D4. Data model (additive)

```prisma
enum SettlementStatus { pending approved rejected reversed }

enum SettlementReversalStatus { requested approved rejected cancelled voided }
enum SettlementReversalOutcome { removed kept already_deleted not_applicable }
enum SettlementReversalKeepReason {
  not_consented
  link_mismatch          // link missing for a non-deleted side, or transaction owned by someone else
  corrected              // any TransactionCorrection row exists for it
  category_changed       // categoryId differs from the category stored on the request
  shared_expense_attached
  modified_after_consent // the transaction's updatedAt differs from the value snapshotted when consent was given
  relation_missing       // both ids are set but the settlement_payment relation pair no longer exists
}

model SettlementReversal {
  id                    String   @id @default(cuid())
  settlementRequestId   String?                       // SetNull: evidence outlives the expense
  openSlot              String?  @unique              // = settlementRequestId while status = requested, else null
  status                SettlementReversalStatus @default(requested)
  requestedByUserId     String
  counterpartyUserId    String
  requesterIsDebtor     Boolean
  debtorRemovesTransaction   Boolean @default(false)  // consent of the debtor side
  creditorRemovesTransaction Boolean @default(false)
  debtorConsentTxUpdatedAt   DateTime?                // Transaction.updatedAt of that side's own transaction when consent was given
  creditorConsentTxUpdatedAt DateTime?
  debtorOutcome         SettlementReversalOutcome?
  creditorOutcome       SettlementReversalOutcome?
  debtorKeepReason      SettlementReversalKeepReason?
  creditorKeepReason    SettlementReversalKeepReason?
  removedDebtorTransactionId   String?                // plain value, joins TransactionCorrection
  removedCreditorTransactionId String?
  amount                Decimal  @db.Decimal(38, 18)  // snapshots, plain values
  currency              String
  sharedExpenseId       String
  sharedExpenseTitle    String
  createdAt             DateTime @default(now())      // = requestedAt
  resolvedAt            DateTime?
  resolvedByUserId      String?                       // null while open and for voided
  settlementRequest     SettlementRequest? @relation(fields: [settlementRequestId], references: [id], onDelete: SetNull)
  requestedBy           User @relation("ReversalRequester", fields: [requestedByUserId], references: [id], onDelete: Cascade)
  counterparty          User @relation("ReversalCounterparty", fields: [counterpartyUserId], references: [id], onDelete: Cascade)
  @@index([settlementRequestId]) @@index([requestedByUserId, createdAt]) @@index([counterpartyUserId, createdAt])
}
```
`SettlementRequest` gains `hiddenByDebtorAt`, `hiddenByCreditorAt` and the back relation `reversals`. Rejected, cancelled and voided rows are never reused: every attempt is a new row, so history is complete.

Notes: `voided` is a system status added to the owner's four because an open attempt must close when its settlement is cascade-deleted with the expense, otherwise it would stay `requested` with a null link forever. Deleting a user deletes their audit rows (`Cascade` on both user FKs, kept deliberately: it is consistent with the rest of the schema and the pre-production data policy; documented in `docs/DATA_MODEL.md`). Outcomes are nullable until resolution. No `reversalOutcome` JSON on the settlement row: the outcome lives in the audit row.

Uniqueness without raw SQL: the request service creates the row with `openSlot = settlementRequestId`; a second concurrent request hits the unique index (`P2002`, mapped to 409), and Serializable isolation makes the check-then-insert race safe. Resolution clears `openSlot` in the same CAS that changes the status. A partial unique index would be the alternative but needs hand-written SQL and owner approval; the nullable-unique column gives the same guarantee with Prisma only. Invariant (tested): because a request clears both hide flags in the same transaction (D3) and hide is refused while an attempt is open (D1), an open attempt never coexists with a hidden row. No pending-reversal guard is added to payment-request creation or approval: the `paidAmount` CAS and the status CAS already serialize those against a reversal (a request approved first raises `paidAmount`, the reversal then lowers by its own amount; the floor check protects against negatives).

### D5. Reversal request
`POST /settlements/:id/reversal` body `{ removeMyTransaction: boolean }` (required, explicit; no default). One `runSerializable` in `debts/services/reversal.service.ts` (`requestSettlementReversal`):
1. `findFirst({ id, OR: [party] })` else 404; 409 unless `isAppliedSettlement` (a pending, rejected, reversed or legacy-unapplied row cannot be reversed).
2. 409 when `amount > participant.paidAmount`.
3. Create the `SettlementReversal` (snapshots, `requesterIsDebtor`, the requester's consent flag on their own side only, and when consent is true the `updatedAt` of the requester's own settlement transaction read in the same transaction; consent with no live own transaction is stored as false) with `openSlot`; P2002 -> 409 "A reversal is already pending".
4. Clear both `hiddenBy*At`.
5. Notify the counterparty `settlement_reversal_requested`.
No settlement, participant, expense or transaction write other than step 4.

### D6. Reject and cancel
`POST /settlement-reversals/:id/reject` (counterparty) and `/cancel` (requester): `updateMany({ id, status: requested, <role user> })` setting the new status, `resolvedAt`, `resolvedByUserId`, `openSlot: null`; count 0 is re-read to answer 404 (not your attempt or missing) or 409 (already resolved, message names the resolution). The settlement stays `approved`. Notify the other party (`settlement_reversal_rejected` / `settlement_reversal_cancelled`).

### D7. Approval algorithm (`approveSettlementReversal`, one `runSerializable`)
Body `{ removeMyTransaction: boolean, ownTransactionUpdatedAt?: ISO datetime }` (required when `removeMyTransaction` is true): the counterparty's own consent, tied to the version of their transaction they were shown (read from existing transaction data, no preview endpoint). The value is stored as that side's consent snapshot.
1. Load the attempt with settlement, participant, expense and both ledger transactions' verification inputs; counterparty-only (404 otherwise), 409 if not `requested`.
2. CAS the attempt: `updateMany({ id, status: requested, counterpartyUserId: userId })` to `approved` (clears `openSlot`, sets `resolvedAt`, `resolvedByUserId`, the counterparty's consent flag). Count 1 or 409.
3. CAS the settlement: `updateMany({ id, ...appliedSettlementWhere })` to `status: reversed`. Count 1 or 409.
4. Floor check and CAS `paidAmount` down by the snapshot amount (same pattern as the old delete), recompute participant status with `participantStatus`.
5. Reopen the expense: `sharedExpense.updateMany({ id, status: settled }, open)`.
6. Transaction removal, two phases: (a) VERIFY both sides first, with `verifyReversalTransaction(tx, side)`, a pure-read function shared with the preview; (b) then delete the verified ones with `deleteTransactionInTx(tx, ownerId, transactionId)`. Verifying both before deleting either matters: deleting one transaction cascades its `TransactionRelation` pair, which would otherwise fail the other side's relation check.
7. Write the per-side outcomes, keep reasons and removed ids onto the attempt row.
8. Notify the requester (`settlement_reversal_approved`) with that side's outcome in plain words; return the debt projection plus the caller's own outcome. A kept transaction on the approver's own side is explained in the response; on the requester's side in their notification.

Any thrown error rolls back every step including the notifications.

### D8. Transaction removal rules (`verifyReversalTransaction`)
Per side (debtor, creditor), a transaction is removed only when ALL hold, re-verified inside the approval transaction:
- the side's id on the request is not null and the transaction exists with `userId` equal to that side's user (link intact, owner matches);
- no `TransactionCorrection` row exists for it (covers amount, date, account and any financial edit);
- its `categoryId` equals the category stored on the request for that side (`debtorCategoryId` / `creditorCategoryId`);
- no `SharedExpense` is attached to it;
- its `updatedAt` equals the snapshot taken when that owner consented (any later edit, even to notes, keeps it); there is no expiry, which would be a new product decision;
- that owner consented (`debtorRemovesTransaction` / `creditorRemovesTransaction`);
- the counterpart relation check, applied only when BOTH transaction ids on the request are non-null: a `settlement_payment` `TransactionRelation` joins the two. If the counterpart id is null (the other transaction was deleted, so `SetNull`), the relation check is skipped for this side and every other check still applies. The rule keys on the ids, never on `linkedTransactionDeletedAt`.
Otherwise the outcome is `kept` with the first failing reason, in this order: `link_mismatch`, `corrected`, `category_changed`, `shared_expense_attached`, `modified_after_consent`, `relation_missing`, `not_consented`. Other outcomes: `already_deleted` when this side's id is null and `linkedTransactionDeletedAt` is set; `not_applicable` for a direct settlement (no transactions ever). Sides are independent; one may be removed and the other kept. A kept transaction stays an ordinary transaction and the owner is told, in the approval response (approver) or the notification (requester), to adjust or delete it manually.

Cross-user write: removing the requester's transaction runs in the approver's request but is scoped to the requester's `userId`, authorized only by the stored consent the requester gave, verified in the same transaction. This is the one place a request modifies another user's record; it is explicit, audited (`TransactionCorrection(delete)` with the owner's `userId`) and notified.

`deleteTransactionInTx(tx, userId, id)` is extracted from `transactions/services/delete.service.ts` (body of the existing `runSerializable` callback, unchanged semantics, including the `linkedTransactionDeletedAt` update, notification cleanup and correction snapshot); `deleteTransaction` becomes a thin wrapper, so there is a single delete path and its unit tests keep covering it.

### D9. No preview endpoint
The earlier draft had `GET /settlements/:id/reversal-preview`; it is dropped. The web shows the caller's own settlement transaction from existing data (the settlement row's own transaction id and `GET /transactions/:id`), sends its `updatedAt` with the consent, and approval re-verifies everything. The caller learns a transaction was kept from the response or notification, with the reason.

### D10. Shared-expense deletion interplay
`removeSharedExpense` (`shared-expenses/services/apply.service.ts`, shared by delete, unshare and transfer-flip) first runs `voidOpenReversals(tx, sharedExpenseId)`: `settlementReversal.updateMany` of `requested` attempts whose settlement belongs to the expense to `voided`, clearing `openSlot`. The cascade then removes participants and requests; the database `SetNull` detaches the evidence, which keeps its snapshots. No transaction is touched by expense deletion. The delete notification text is unchanged. Reading history for deleted expenses uses `GET /settlement-reversals`, which lists by party and does not need the settlement.

### D11. Reads and projection
- `GET /debts` response: each settlement row gains `reversals` (attempts for that row, newest first, projected) and the payload gains `reversalRequests` (attempts awaiting the caller's decision, plus the caller's own open ones) for the awaiting-approval tab. `GET /settlement-reversals?status=&page=` lists the caller's attempts across expenses (including those whose settlement is gone). Every query is scoped by `requestedByUserId` or `counterpartyUserId`; a stranger gets nothing or 404.
- Projection per viewer: own-side `outcome`, `keepReason` and consent only; the other side's fields are dropped (`reversalPrivacy.ts`, same style as `withSettlementPrivacy`). Snapshot fields and timestamps are visible to both parties. `removed*TransactionId` is own side only.
- Hidden rows: never listed (D2) but their reversal history stays readable via `/settlement-reversals`.

### D12. Notifications
Four additive `NotificationType` values: `settlement_reversal_requested`, `settlement_reversal_approved`, `settlement_reversal_rejected`, `settlement_reversal_cancelled`. Texts name the person (`userLabel`), amount and expense title, never ids, e.g. "Ana asked to reverse the 120.00 MXN settlement for Dinner. Nothing changes until you approve." Approved text includes the receiver's own transaction outcome ("Your transaction was removed" / "Your transaction was kept because it was edited; delete or adjust it yourself if needed"). Metadata `sharedExpenseId`, `participantId` and `reversalId`, plus `groupId` when applicable, so `notificationTarget.ts` opens Debts on the request; when the expense no longer exists the existing tolerance rule (unknown ids open `/debts`) applies. Dedupe key per attempt and event. Push delivery uses the existing path.

### D13. Concurrency matrix (all Serializable, all verified by Docker tests)
Request vs request: unique `openSlot`, one 201 and one 409. Approve vs approve: attempt CAS. Approve vs expense delete: `voidOpenReversals` runs before the cascade in the same transaction as the expense delete, so an `approved` attempt can never point at a deleted settlement (tested; the loser gets 404 or 409). Approve vs cancel/reject: attempt CAS, one winner. Approve vs hide: hide requires no open attempt and the approval does not read hide columns; whichever commits first wins and the loser retries or gets 409. Approve vs concurrent payment approval: `paidAmount` CAS. Approve vs user deleting their own transaction: verification and deletion are in one Serializable tx, loser retries (the helper's retry message).

### D14. Parity architecture
One shared service per operation; REST controller, `/v1` route and MCP tool call the same service and the same shared Zod schema (`packages/shared`). `/v1`: `requireScope("read")` for reads, `requireScope("write")` plus `auditV1Write(op)` for writes. MCP: reads registered for every credential, writes only with `write` and always through `runWrite` (audit `mcp.<tool>`). No tool takes a user id: the acting user is `auth.extra.userId`, so an agent cannot act as the counterparty, and services answer 404 when the caller is the wrong party (approve of one's own request, cancel by the counterparty). Approving or reversing creates or removes real ledger entries; tool descriptions say so, carry `destructiveHint: true`, and instruct the assistant to confirm with the user first. `destructiveHint` is true for approve, reject, batch approve, reversal approve/reject/cancel, hide (`delete_settlement`), `delete_shared_expense`, `delete_*` and direct settle, and false for previews, lists and request tools (see the matrix column). Batch approve and batch request are capped at 50 entries on every interface (the shared schemas gain `.max(50)`). The gaps and their sizing are in `parity-matrix.md`.

New REST/`/v1`/MCP surface for this change:

| Operation | REST | /v1 | MCP |
|---|---|---|---|
| Hide settlement | `DELETE /settlements/:id` | same, `write` | `delete_settlement` |
| Request reversal | `POST /settlements/:id/reversal` | same, `write`, audit `settlementReversal.request` | `request_settlement_reversal` |
| Approve / reject / cancel | `POST /settlement-reversals/:id/{approve,reject,cancel}` | same, `write`, audits `settlementReversal.approve|reject|cancel` | `approve_settlement_reversal`, `reject_settlement_reversal`, `cancel_settlement_reversal` |
| List attempts | `GET /settlement-reversals` | same, `read` | `list_settlement_reversals` |

### D15. Web UX
- Debts history rows (`DebtSettlementList`): action "Hide" for both parties (confirm copy: "Remove from your history. The debt stays settled; nothing else changes."), plus "Request reversal" on applied approved rows. "Reversed" badge on reversed rows; the row shows the reversal attempt timeline (requested, decided, by whom, when).
- Request reversal dialog: explains that nothing changes until the other person approves, shows the user's own transaction (from existing data) and a checkbox "Also remove my transaction (the one created by this settlement)", default off; when the preview says it cannot be removed the checkbox is disabled with the reason.
- Awaiting-approval tab: pending reversal card for the counterparty with Approve / Reject, the own transaction and checkbox (consent is per side and explicit), and a Cancel button on the requester's own open card.
- After approval the result panel states the caller's transaction outcome and, when kept, what to do.
- Errors show the server message. Components follow `apps/web/CLAUDE.md` page-module layout (components/hooks/types under `pages/Debts`), clients in `services/debts.client.ts`.

### D16. Docs
`docs/DOMAIN_LOGIC.md` (replace "Deleting settlements" text, add Reversal and Hide), `docs/DATA_MODEL.md` (new model and enum values), `docs/PUBLIC_API.md` (route table, MCP tool list and counts, exceptions list; a note that the audit operations `settlement.delete` and `mcp.delete_settlement` now mean hide), `docs/DATA_MODEL.md` also states that deleting a user removes their reversal audit rows.

### D17. Parity exceptions (documented, not silent)
- Web-only by nature: browser push subscription (`/push`), OAuth consent screen, session refresh.
- `filtered`-mode batch selection of imported transactions stays web-only: it expands a query into an unbounded set, which an agent credential must not do silently; `ids` mode (1 to 50) is available everywhere.
- `TransactionCorrection` has no read surface on any interface today (audit-only), so there is nothing to mirror; reversal outcomes expose the removed transaction's own id for lookup in future audit tooling.
- Group delete is outside Debts and Transactions; it stays REST/web-only and is listed in the matrix as an out-of-scope follow-up INTENT candidate.

## Owner decisions needed

None that change the approved direction. Two defaults taken, both reversible: (1) `voided` as a fifth attempt status (needed so expense deletion closes open attempts); (2) the related-transactions tab keeps showing a hidden settlement. Say so if either is not acceptable.

## Risks

- `ALTER TYPE ... ADD VALUE` migrations: Prisma-generated. The migration must not use a new enum value (as a default, in an index or in data) in the same migration; none of the columns do. No hand-written SQL.
- The approver's request deletes the requester's transaction; mitigated by stored consent, full re-verification, scoped delete, correction audit row and notification.
- Larger MCP surface (about 14 new tools); mitigated by one shared service per operation and parity tests that enumerate the matrix.
