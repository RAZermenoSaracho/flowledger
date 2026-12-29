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

## Atomic edits and settlement guards

The owner's transaction update can convert, edit or disable sharing atomically. Participant rows are diffed by id/userId, preserving payments and status; client payment fields are ignored. Duplicate conversion returns 409 "This transaction is already shared". Structural edits are owner-scoped in database queries.

The same guards apply to transaction updates and legacy shared-expense updates/deletes, with 400 field-addressable errors (409 for the accepted-or-paid guard below):

- A share cannot fall below paid amount plus pending settlement amounts.
- The currency of a shared transaction changes only when the same update restates `sharedExpense.participants` (or turns sharing off); otherwise 400 on `executionCurrency`. Restated shares take the new currency; every app user's share is proposed (again) and its participant notified, manual shares stay accepted. Once any share has a payment or a pending, approved or reversed request the currency cannot change at all; record a new expense instead. Nothing is converted. The web form empties custom shares on a currency change and recalculates equal splits.
- A settled allocation (accepted and fully paid) is immutable: no change of share, user, direction or acceptance, no removal, no new settlement request. Add an additional allocation instead.
- A share with a payment or pending request cannot be raised; the extra amount goes in an additional allocation line.
- Additional allocation lines: participant input may carry the row `id`. An id-less app-user input matches the user's only row; with several rows it needs an `id` (400 "participant id required"). A new line for a user who already has rows is allowed only when every existing row has payment activity (else 400 "Edit the existing allocation instead"). New lines start `proposed` with their own invitation. Accept/reject takes an optional `participantId`; without it all of the caller's proposed lines are answered.
- Removing a single participant requires zero payments and no pending request, and the share must not be accepted by an app user (409 "Ask the participants to reverse them first"; manual participants are always accepted and removable). This guard applies only to participant removal; deleting the whole shared expense and disabling sharing are not refused (see "Deleting settlements and shared expenses").
- Concurrency: settlement request creation runs in a Serializable transaction (conflict gives 409 "Please retry"); approval and direct settle use compare-and-set updates (409 on a concurrent change). Database uniqueness of one pending request per debt is not enforced without a migration.
- Disabling sharing and `DELETE /shared-expenses/:id` are never refused for accepted or paid shares or settlements: both run the same Serializable removal and notify the participants (a concurrent change gives 409 "Please retry"). No transaction of any user is touched.
- Expense/income direction changes and conversion to transfer are blocked by payments or pending requests; transfers cannot be shared.
- Allocated shares cannot exceed the transaction amount.

## Deleting the original transaction

`DELETE /transactions/:id` (REST, `/v1`, MCP) removes only the caller's transaction and the caller's own notifications about it, in one database transaction. It is never refused for payments or settlements. A linked shared expense is detached: the snapshot (`originType`, `originCurrency`, `originGroupId`, `originCategoryId`) is written and `transactionId` becomes null, while shares, accepted obligations, payments and settlements stay exactly as they were and the debt views show "Original transaction deleted". A pending request on a detached expense can still be approved from the snapshot. `sharedExpenseOrigin()` is the single read path for type, currency, group and category; viewers outside the Group get the snapshot Group and category hidden. A detached expense accepts only title and status edits (participant edits are 409). A settlement request whose debtor or creditor transaction is deleted keeps its status, the share stays paid, and `linkedTransactionDeletedAt` is set once; nothing is reversed and the counterparty's transaction is untouched.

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
