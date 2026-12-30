# Shared Expenses

A `SharedExpense` is created on an existing expense or income `Transaction`.

- `ownerUserId` is the user who paid (expense, so each participant owes the owner their share) or who received the money (income, so the owner owes each participant their share). Invitation wording on the Debts awaiting-acceptance list follows this direction.
- `totalAmount` mirrors the transaction amount.
- `status`: `open` → `settled` (all participants paid) or `cancelled`.

## Participants

`SharedExpenseParticipant` — each participant has:
- `userId` (optional — can be a named non-registered person)
- `participantName` — owner-entered label for manual participants; app users use their live public identity
- `shareAmount` — what they owe
- `paidAmount` — what they've paid (incremented as settlements are approved)
- `status` — `pending` / `partial` / `paid`
- `acceptance` — `proposed` / `accepted` / `rejected`, independent of payment status

Sum of `shareAmount` across participants must not exceed the transaction amount; the remainder is the owner's own share.

## Ownership, allocation, acceptance and payment

The four independent sharing concepts are ownership/edit rights (only the owner changes structure), allocation/proposal (the owner proposes shares), acceptance/rejection (the participant consents), and settlement/payment (paid amounts and payment status). An allocation does not itself create an obligation. Group membership separately grants access to Group data; adding a Group member remains immediate and does not accept a share.

Other users appear only as `{ id, username, nickname, displayName }`, never email, phone, avatar or authentication identifiers. `displayName` is null for `username_only` and the name for `username_and_name`. Nickname is always public when set, optional and non-unique. Labels join nickname and visible name with ` · ` and append ` (@username)`, or show `@username` alone. Visibility governs only the private name. Own-profile reads retain private fields, nickname, username and visibility. User search matches exact username first, then case-insensitive username or nickname prefix, requires three characters, caps at ten, excludes self and blocks in either direction, and is limited per user.

Sharing is universal on owned expense/income transactions: Group membership is not required, and manual participants are supported. Blocked invitations fail with 400 "This user can't be invited." A non-member participant sees only the shared expense and transaction summary, without Group data, account, notes or personal category.

New app-user shares are proposed; manual shares are always accepted. Only the participant can accept or reject a proposed share; another caller gets 404 and a repeated response gets 400. Accepted shares alone count in debts, balances and settlement requests. Proposed shares appear in `awaitingAcceptance` for both sides; rejected shares appear in `rejectedShares` for the owner.

Raising an accepted share or flipping its debt direction proposes it again. Lowering a share or editing a title preserves acceptance. A rejected share is re-proposed only when its amount changes. Invitation/update and accept/reject notifications are deduplicated to one unread notification per recipient, expense and type, and suppressed for blocked senders.

## Atomic edits and corrections

The owner's transaction update can convert, edit or disable sharing atomically. Participant rows are diffed by id/userId; client `paidAmount` is read only for manual participants. Duplicate conversion returns 409 "This transaction is already shared". Structural edits are owner-scoped in database queries.

A correction changes shares, never payments or anyone else's transactions. The same rules apply to transaction updates and legacy shared-expense updates/deletes (400 field-addressable errors):

- Lowering or removing an expense share needs no approval, even when paid or fully settled. What was paid above the new share is owed back to the participant (see [Money flowing back](debts-and-settlements.md)).
- A removed row that was accepted by an app user, has a payment, a settlement or earlier corrections is kept with share `0` ("Cancelled"); any other row is deleted. Naming the same person again restores the kept row.
- A share with a payment or pending request can be raised only up to the highest amount the participant accepted (`corrections[].ceiling`); more goes in an additional allocation line. Raising an accepted share above that amount, or flipping its direction, proposes it again.
- A share of an income record cannot fall below paid plus pending: the owner is the debtor there.
- Every amount change or currency move on a kept row, and every correction of a manual `paidAmount`, is appended to `corrections` and notifies the participant. The entry of a move carries `fromCurrency` (of `from` and `paidFrom`) beside `currency` (of `to`, `paidTo` and `ceiling`).
- **Confirmation.** A change that lowers or withdraws what another person sees, or moves a share they accepted to another currency, answers 409 with `code: "confirmation_required"`, `consequences[]` (participant, share before and after, paid, pending requests) and `confirm`, a hash of exactly that state. Resending with `confirm` applies it; if anything moved meanwhile the answer is a new 409. Raising and proposing need no confirmation.
- A pending request on a lowered or cancelled share stays approvable, up to the accepted amount; the excess is then owed back.
- The transaction type cannot change while a participant has a payment or a pending or approved settlement: reverse or withdraw them first. Transfers cannot be shared.
- Additional allocation lines: participant input may carry the row `id`. An id-less app-user input matches the user's only row; with several rows it needs an `id` (400 "participant id required"). A new line for a user who already has rows is allowed only when every existing row has payment activity (else 400 "Edit the existing allocation instead"). New lines start `proposed` with their own invitation. Accept/reject takes an optional `participantId`.
- The currency of a shared transaction changes only when the same update restates `sharedExpense.participants` (or turns sharing off); otherwise 400 on `executionCurrency`. Restated shares take the new currency; every app user's share is proposed (again) and its participant notified, manual shares stay accepted. Once any share that is not cancelled has a payment or a pending, approved or reversed request the currency cannot change at all; record a new expense instead. Nothing is converted. Moving a share an app user accepted asks for confirmation (`consequences[].toCurrency`); a pending one needs none. A cancelled share keeps its currency and its money owed back; naming its user again after a currency change restores it in the new currency, or adds a new line when money is recorded on it. The web form empties custom shares on a currency change and recalculates equal splits.
- Concurrency: settlement requests and shared-record edits run in Serializable transactions (409 "Please retry"); approval and direct settle use compare-and-set updates.
- Allocated shares cannot exceed the transaction amount.

**Removing sharing** (disabling it, deleting the shared expense, or deleting the transaction with the default `shares=cancel`) cancels the kept rows and marks the expense `cancelled`; when no row has to be kept, the expense is removed.

## Deleting the original transaction

`DELETE /transactions/:id` (REST, `/v1`, MCP) removes only the caller's transaction and the caller's own notifications about it, in one database transaction. It is never refused for payments or settlements. With `shares=cancel` (default) the shares are cancelled first, as above; `shares=keep` ("Only remove my record") leaves them. Cancelling asks for confirmation when others are affected, a withdrawn invitation included; keeping asks only when someone accepted, paid or requested settlement, since an untouched invitation stays as it is. A linked shared expense is then detached: the snapshot (`originType`, `originCurrency`, `originGroupId`, `originCategoryId`, `originDate`) is written and `transactionId` becomes null, and with `shares=keep` shares, accepted obligations, payments and settlements stay exactly as they were and the debt views show "Original transaction deleted". A pending request on a detached expense can still be approved from the snapshot. `sharedExpenseOrigin()` is the single read path for type, currency, group and category; viewers outside the Group get the snapshot Group and category hidden. A detached expense accepts only title and status edits (participant edits are 409). A settlement request whose debtor or creditor transaction is deleted keeps its status, the share stays paid, and `linkedTransactionDeletedAt` is set once; nothing is reversed and the counterparty's transaction is untouched.

## Debt direction logic

Located: `apps/api/src/modules/debts/utils/debtDirection.ts`

Debt direction depends on the transaction type:

| Transaction type | Debtor | Creditor |
|---|---|---|
| `expense` | Participant (`userId`) | Expense owner (`ownerUserId`) |
| `income` | Income owner (`ownerUserId`) | Participant (`userId`) |

For income shared expenses, the owner owes participants their allocated income. For expense shared expenses (e.g., dinner split), the owner paid and participants owe them.

Manual participants (`userId = null`) have `debtorUserId` or `creditorUserId` set to `null` — they are external and cannot participate in digital settlements.

`isDebtRelevantToUser(debt, userId)` — returns true if the user is the owner or participant.

**Limits of restoring.** Raising an app user's share, from any amount, passes the same block check as inviting them. After someone keeps money owed back to them, the owner can raise the share without their acceptance only up to the share they were left with. Responses carry the latest 100 `corrections` of a share and `correctionsCount`; the stored history is complete.

**Removed card income.** Deleting a shared record stores whether it was income on a credit card (`originCardIncome`, never returned to clients), so it keeps counting for no one. Records removed earlier have no value and count as before.
