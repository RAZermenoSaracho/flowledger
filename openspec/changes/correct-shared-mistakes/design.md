## Decisions

- **Signed position, contained.** `getDebtDirection` keeps returning the natural direction. A `debtPosition(debt)` helper returns debtor, creditor and the absolute outstanding (swapped when `paidAmount > shareAmount`); balances, requests and direct settle use it. A `settlementSign(request)` helper returns -1 when the request's debtor is the natural creditor; approval, preview and reversal apply `paidAmount += sign * amount`. No column marks a return.
- **Cancelled means `shareAmount = 0`.** Checked before `status` everywhere (`paid` is stored for 0/0). No enum change. A cancelled expense sets `SharedExpense.status = cancelled`.
- **History.** `corrections`: appended `{ at, from, to, currency, accepted }`. The accepted ceiling is the largest `from` or `to` accepted in the current currency. It bounds raising without consent and approving a pending request after a lowering (`paid <= ceiling`), so a request made redundant by a direct settle still fails.
- **Request schemas stay positive.** Cancelled rows are left out of drafts; omitting one is a no-op, naming its user again restores it up to the ceiling.
- **Confirmation.** `confirm` = SHA-256 of the consequence list (rows, old and new share, paid, pending request ids, acceptance), computed inside the Serializable transaction that writes. No preview endpoints. DELETE takes `confirm` and `shares=cancel|keep` as query parameters; PATCH takes `confirm` in the body. `deleteTransactionInTx` (used by reversal approval) is unchanged.
- **Income-origin shares** never go below `paidAmount` plus pending requests, so cancelling lowers them to that floor and no participant ever owes money back without consent.
- **Release order.** #295, then #296, then this change. No step relies on the income-reimbursement matching that #295 removes.

## Known limits

- "Only remove my record" leaves debts but no date: under #295 the share leaves everyone's expense figures. No `originDate` column; the consequences say so.
- A deleted transaction cannot be restored, so a mistaken delete is re-entered; money already paid stays owed back beside the new share.
- Manual participants have no settlement request rows (requests require a user), so their direct settlement cannot be undone.
- Accepting does not carry the amount seen (existing gap).

## Migration

`ALTER TABLE "SharedExpenseParticipant" ADD COLUMN "corrections" JSONB;` Rollback: drop the column; no data is rewritten.
