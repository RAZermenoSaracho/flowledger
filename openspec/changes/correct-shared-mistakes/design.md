## Decisions

- **Signed position, contained.** `getDebtDirection` keeps returning the natural direction. A `debtPosition(debt)` helper returns debtor, creditor and the absolute outstanding (swapped when `paidAmount > shareAmount`); balances, requests and direct settle use it. A `settlementSign(request)` helper returns -1 when the request's debtor is the natural creditor; approval, preview and reversal apply `paidAmount += sign * amount`. No column marks a return.
- **Undoing alone.** A direct settlement is undone without approval only while nothing is owed back to its debtor.
- **Cancelled means `shareAmount = 0`.** Checked before `status` everywhere (`paid` is stored for 0/0). No enum change. A cancelled expense sets `SharedExpense.status = cancelled`.
- **History.** `corrections`: appended `{ at, from, to, currency, accepted }`. The accepted ceiling is the largest `from` or `to` accepted in the current currency. It bounds raising without consent and approving a pending request after a lowering (`paid <= ceiling`), so a request made redundant by a direct settle still fails.
- **Request schemas stay positive.** Cancelled rows are left out of drafts; omitting one is a no-op, naming its user again restores it up to the ceiling.
- **Confirmation.** `confirm` = SHA-256 of the consequence list (rows, old and new share, paid, pending request ids, acceptance), computed inside the Serializable transaction that writes. No preview endpoints. DELETE takes `confirm` and `shares=cancel|keep` as query parameters; PATCH takes `confirm` in the body. `deleteTransactionInTx` (used by reversal approval) is unchanged.
- **Income-origin shares** never go below `paidAmount` plus pending requests, so cancelling lowers them to that floor and no participant ever owes money back without consent.
- **Manual participants** have no settlement rows, so the owner sets their `paidAmount` in the share edit (ignored for app users), recorded in `corrections`.
- **Currency change (#296).** A row with a share follows the record's currency and is proposed again. An accepted share asks for confirmation first (`toCurrency` on its consequence), and a kept row records the move in `corrections` with `fromCurrency`. The currency guard skips cancelled rows: one with money keeps its currency and naming its user again adds a new line.
- **Original date (PR 3).** While the transaction exists its date is read live, so corrections need no syncing; `originDate` is written only when the transaction is removed. Unknown dates stay null, are shown as unknown, and dated reports, budgets and reconciliation disclose the amounts left out.
- **Release order.** #295, then #296, then this change. No step relies on the income-reimbursement matching that #295 removes.

- **Removed refunds.** When only the record is removed, `originCategoryId` stores a refund's offset category; an expense category on a removed income is what marks it as a refund.

- **Card income (owner approved).** `originCardIncome` is written only when the record is deleted; no backfill.
- **Waiver.** Keeping the excess appends a `waived` history entry, which resets the accepted ceiling to the share left.

## Known limits

- Expenses detached before `originDate` exists keep a null date (no backfill): their shares are outside dated figures and disclosed as such.
- Deleting a removed refund's expense category later turns its share into an income share.
- Shared card income removed before `originCardIncome` existed counts for the participant: nothing stored says it was on a card.
- A deleted transaction cannot be restored; the delete dialog says so. A mistaken delete is re-entered, and money already paid stays owed back beside the new share.
- Accepting does not carry the amount seen (existing gap).

## Migration

`ALTER TABLE "SharedExpenseParticipant" ADD COLUMN "corrections" JSONB;` PR 3: `ALTER TABLE "SharedExpense" ADD COLUMN "originDate" TIMESTAMP(3);` and `ADD COLUMN "originCardIncome" BOOLEAN;`. Rollback: drop the columns; no data is rewritten.
