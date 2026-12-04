# settlement-reversal Specification

## Purpose
Defines the two-party settlement reversal workflow (request, approve, reject, cancel) that undoes an approved settlement, its audit history, and the handling of the automatic settlement transactions.

## Requirements

### Requirement: Deleting a settlement only hides it for the caller

`DELETE /settlements/:id` (also `DELETE /v1/settlements/:id` and MCP `delete_settlement`) SHALL set only the caller's `hiddenByDebtorAt` or `hiddenByCreditorAt` on a settlement of which the caller is debtor or creditor and which is approved, rejected or reversed. It SHALL NOT change the debt, `paidAmount`, participant or expense status, any `Transaction` or `TransactionRelation`, SHALL NOT create a notification, and SHALL NOT allow a new payment request on a settled debt. It SHALL be idempotent, return 404 for a non-party or missing row, and 409 for a pending request or while a reversal attempt is open. The hide filter SHALL be applied at the query/projection boundary after balance calculations and SHALL NOT be implemented inside the privacy projection recursion; neither party's hide column SHALL be observable by the other. Both parties MAY hide.

#### Scenario: Creditor hides a paid settlement
- **WHEN** the creditor hides an approved settlement that settled the debt
- **THEN** the row disappears from the creditor's history, the debtor still sees it, the debt stays settled, no transaction or balance changes and no notification exists

#### Scenario: Hide twice
- **WHEN** the same hide is sent twice
- **THEN** both succeed and nothing changes after the first

#### Scenario: Stranger or pending row
- **WHEN** a non-party hides, or a party hides a pending request
- **THEN** the response is 404 for the stranger and 409 for the pending request, and nothing changes

#### Scenario: No duplicate payment
- **WHEN** either party hides a settled debt's settlement and the debtor requests a payment
- **THEN** the request is refused because no balance is outstanding

### Requirement: A reversal is a separate two-party workflow

Either party of an applied approved settlement (approved with `isAppliedSettlement`, including direct settlements) SHALL be able to request a reversal with an explicit `removeMyTransaction` choice. The counterparty SHALL approve or reject, and the requester SHALL cancel while the attempt is open. Nothing financial SHALL change before approval; rejection and cancellation SHALL leave the settlement approved. Only one attempt per settlement MAY be open, enforced by a unique `openSlot`, and a concurrent second request SHALL get 409. The request SHALL be refused (409) when the settlement is not applied or its amount exceeds the participant's `paidAmount`, SHALL clear both parties' hide flags so the counterparty sees the row (an open attempt never coexists with a hidden row), and SHALL notify the counterparty. The requester's consent given at request time SHALL stay valid unless the requester cancels. Creating or approving other payment requests SHALL NOT be blocked by an open attempt.

#### Scenario: Request changes nothing
- **WHEN** a party requests a reversal
- **THEN** an attempt exists in status `requested`, the settlement is still approved, and `paidAmount`, expense status and all transactions are unchanged

#### Scenario: Hidden row becomes visible
- **WHEN** the counterparty had hidden the settlement and the other party requests a reversal
- **THEN** the counterparty sees the row and the pending attempt

#### Scenario: Wrong role
- **WHEN** the requester approves their own attempt, or the counterparty cancels it
- **THEN** the response is 404 and the attempt is unchanged

#### Scenario: Reject and cancel
- **WHEN** the counterparty rejects, or the requester cancels, an open attempt
- **THEN** the attempt is `rejected` or `cancelled` with actor and timestamp, the settlement is still approved, and the other party is notified

#### Scenario: Concurrent requests
- **WHEN** both parties request a reversal at the same time
- **THEN** exactly one attempt is created and the other call returns 409

### Requirement: Approving a reversal is atomic and restores the debt

Approval SHALL run in one Serializable transaction: claim the attempt (`requested` to `approved`), set the settlement `reversed` with a compare-and-set, lower `paidAmount` by the snapshot amount with a compare-and-set and recompute the participant status, reopen a `settled` shared expense, remove verified and consented transactions (below), record the outcomes on the attempt and notify the requester. Any failure SHALL roll back every step. A concurrent approve, cancel, reject or expense deletion SHALL produce exactly one winner and 409 for the others. After approval the outstanding balance SHALL be payable again with a new request, the old request SHALL NOT be re-approvable, and a share whose payment was reversed SHALL be editable under the ordinary share guards.

#### Scenario: Approval restores the balance
- **WHEN** the counterparty approves a reversal of a fully paying settlement
- **THEN** the settlement is `reversed`, `paidAmount` is reduced, the share is pending or partial again, the expense is open, and a new payment request is possible

#### Scenario: Reversed rows stay in history
- **WHEN** a settlement is reversed
- **THEN** it remains in both parties' history with a Reversed status

#### Scenario: Expense deleted during approval
- **WHEN** approval and expense deletion race
- **THEN** one wins, and an `approved` attempt never points at a deleted settlement

#### Scenario: Atomic failure
- **WHEN** any step of the approval fails
- **THEN** no settlement, participant, expense, transaction or notification change persists

### Requirement: Own automatic transactions are removed only when verified and consented

During approval each party's automatic settlement transaction SHALL be removed only when its link on the request is intact and owned by that party, a `settlement_payment` relation joins the two ledger transactions, no `TransactionCorrection` row exists for it, its category equals the category stored on the request, no shared expense is attached, its `updatedAt` equals the value recorded when its owner consented (any later edit, even to notes, keeps it, with no expiry), and its owner consented (the requester at request time, the counterparty at approval). The `settlement_payment` relation is required only when both transaction ids on the request are non-null. Both sides SHALL be verified before either is deleted, re-verified inside the approval transaction, and deleted through the same delete path as a normal transaction delete (writing `TransactionCorrection(delete)`). Otherwise the transaction SHALL be kept unchanged with a recorded reason and the owner told how to adjust it. A side whose transaction was already deleted SHALL be `already_deleted`; a direct settlement SHALL be `not_applicable`. Another user's transaction SHALL never be modified without that user's stored consent, and an agent SHALL never act as the counterparty.

#### Scenario: Both consent
- **WHEN** both parties consented and both transactions are untouched
- **THEN** both transactions are deleted, two correction rows exist, and both outcomes are `removed`

#### Scenario: Edited transaction is kept
- **WHEN** the requester consented but edited their transaction before approval
- **THEN** it is kept with reason `corrected`, the counterparty's removal still proceeds if verified, and the requester is notified how to adjust it

#### Scenario: Not consented
- **WHEN** a party did not consent
- **THEN** their transaction is untouched with reason `not_consented`

#### Scenario: Other side deleted first
- **WHEN** one party had already deleted their own transaction
- **THEN** their side is `already_deleted` and the other side is still removed when every other check passes, because the relation check is skipped when the counterpart id is null

#### Scenario: Edited after consent
- **WHEN** the requester consented and later changed only the notes of their transaction
- **THEN** it is kept with reason `modified_after_consent`

#### Scenario: Relation gone with both ids set
- **WHEN** both ids are set but the relation pair no longer exists
- **THEN** the side is kept with reason `relation_missing`

### Requirement: Every reversal attempt is kept as audit history

Each attempt SHALL be one `SettlementReversal` row with requester, counterparty, per-side consent, status (`requested`, `approved`, `rejected`, `cancelled`, `voided`), requested and resolved timestamps, resolving user, per-side outcome and keep reason, and plain-value snapshots (amount, currency, shared expense id and title). The row SHALL link to its settlement with `SetNull`, so deleting the shared expense SHALL NOT delete it; an attempt still open at that moment SHALL become `voided` before the cascade, in the same transaction as the expense delete. Rows SHALL never be overwritten by a later attempt. Only the two parties SHALL read an attempt, each seeing only their own side's outcome, consent and removed transaction id. `GET /settlement-reversals` SHALL list the caller's attempts including those whose settlement no longer exists.

#### Scenario: Several attempts
- **WHEN** a reversal is rejected and a second one is later approved
- **THEN** two rows exist with their own actors and timestamps

#### Scenario: Expense deleted
- **WHEN** the owner deletes the shared expense after an approved reversal and an open attempt on another settlement
- **THEN** the approved attempt stays with a null settlement link and intact snapshots, the open one is `voided`, and both parties can still list them

#### Scenario: Stranger
- **WHEN** a user who is neither party reads or acts on an attempt
- **THEN** the response is 404

### Requirement: Reversal notifications are clear and id-free

The system SHALL notify the counterparty of a request (`settlement_reversal_requested`) and the other party of an approval, rejection or cancellation (`settlement_reversal_approved`, `settlement_reversal_rejected`, `settlement_reversal_cancelled`). Messages SHALL name the person, amount and expense title, state what changed or that nothing changed, and include the recipient's own transaction outcome with actionable guidance when it was kept, and SHALL NOT contain internal ids. Hiding SHALL NOT notify.

#### Scenario: Approved with a kept transaction
- **WHEN** the requester's transaction was kept
- **THEN** their notification says it was kept, why, and that they can delete or adjust it themselves
