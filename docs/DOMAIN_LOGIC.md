# Domain Logic

---

## Groups

Groups are the multi-user collaboration unit in FlowLedger. They replace the old "Household" concept — never introduce that term.

- A Group has one owner (`ownerUserId`) and any number of members (`GroupMember`).
- Groups own categories (`Category.groupId`). Group members can use these categories.
- Transactions can be scoped to a group (`Transaction.groupId`). Group transactions appear in group reports.
- Groups can be archived (soft delete).
- Group admin: Group admins (members with role `admin`) can update, archive, restore or delete the group and add members and categories.
- Delete guard: deleting a group or a group category returns 409 ("Other users have records in this group. Archive it instead." for a group, "Other users have records using this category. Archive it instead." for a category) while another user's transaction, imported transaction or settlement request references the group or category. The check and delete run in one Serializable transaction (a concurrent conflict is a 409 retry). Archive is the supported alternative on web, `/v1` and MCP; personal categories and the deleter's own references are unaffected.

### Membership rules
- Only group members can access group categories or create group-scoped transactions.
- The `getGroupMembership()` helper in `groups/services/read.service.ts` enforces this in transaction and category operations.

---

## Categories

Two scopes:

1. **Personal categories** — `groupId = null`. Accessible to one user via `CategoryUser` join.
2. **Group categories** — `groupId` set. Accessible to all group members.

Categories have a `type` (`income` or `expense`). This type is enforced when assigning categories to transactions and imported transactions.

### Expense offset categories

An income transaction can have an `expenseOffsetCategoryId`. This is used for settlement income transactions — the creditor receives money that "offsets" an expense in a specific category (e.g., "Received rent payment → offset Housing expense").

In reports, expense offset amounts are subtracted from the expense category's net total and from the income category's net total, preventing double-counting of settlement flows.

---

## Transactions

| Type | Accounts | Category |
|---|---|---|
| `income` | `accountId` optional | Required (unless group transaction) |
| `expense` | `accountId` optional | Required (unless group transaction) |
| `transfer` | Both `accountId` AND `transferToAccountId` required | None allowed |

Transfers: cannot have categories, groups, or shared expenses. Source and destination accounts must differ.

### Date and time

`Transaction.date` is a UTC instant. The web app converts it to and from the device timezone for display and entry, and always sends a full UTC ISO instant on writes.

- **Writes:** a bare `YYYY-MM-DD` means 00:00 UTC; an offset datetime is normalized to its UTC instant. An update that omits `date` preserves the stored value.
- **Range filters:** `dateFrom` is inclusive. A datetime `dateTo` is exclusive; a bare `dateFrom`/`dateTo` covers whole UTC days. The web app sends instants for local-day boundaries (the start of the local day, and the start of the next local day for an upper bound).
- **Web date filter values:** a date filter value is `YYYY-MM-DD` (whole local days) or `YYYY-MM-DDTHH:mm` (local time to the minute), entered through one always-visible `datetime-local` field with no toggle (while empty and focused it shows a local draft of today at `00:00` for a lower bound or `23:59` for an upper bound and emits nothing until changed, so a date alone covers the whole day; a bare saved date displays at that default time). A partly filled or non-four-digit-year entry is not applied and shows "Incomplete or invalid, not applied". `filterBoundInstant` converts it to a UTC instant for a half-open `[start, end)` range: a lower bound starts at its day or minute, and an upper bound is the start of the next day or minute, so an "at most" time is inclusive of its displayed minute (2:30 PM matches stored times through 2:30:59.999 PM). This applies to list searches and to the Reports `dateFrom`/`dateTo`; chips show the value in the device locale.
- **Monthly cashflow:** buckets months in the optional IANA `timeZone` filter, defaulting to UTC. The web client sends the device timezone; API and MCP callers that omit it get UTC months.

### Currency

Every `Transaction` is denominated in `executionCurrency` (defaults to the account's currency, falling back to the user's `preferredCurrency`, falling back to `"USD"`). `resolveTransactionCurrencyFields()` in `transactions/utils/transactionCurrency.ts` looks up the live rate from `executionCurrency` to the user's `preferredCurrency` (via `currencies/services/read.service.ts`'s `getExchangeRate()`) and snapshots it as `exchangeRate`, with `amountInPreferredCurrency = amount * exchangeRate`. This snapshot is only recomputed when the transaction's `executionCurrency` or `amount` changes — it does not retroactively update if the user later changes their `preferredCurrency`.

### Account balance calculation

`calculateAccountBalance` in `transactionCalculations.ts` is the only balance function (accounts list and financial overview). It sums in exact `Prisma.Decimal` using persisted native amounts:

`initialBalance + Σ income.accountAmount − Σ (expense | transfer-out).accountAmount + Σ transfer-in.destinationAmount`

- **Native amounts:** `resolveAppliedAmounts()` in `transactions/utils/appliedAmounts.ts` sets `accountAmount`/`destinationAmount` on every write path (web, `/v1`, MCP, import, settlement). Equal currencies copy `amount`; different currencies require the stated value (400 otherwise). No rate lookup is involved, so a current rate is only ever a suggestion.
- **Valuations:** `currentBalanceInPreferredCurrency` converts the native balance at the current rate after the sum. A rate change never alters a native balance or a recorded amount.
- **Fee:** `feeAmount` is detail only. The applied amounts already include it, so it is neither subtracted again nor reported as an expense (transfers stay out of reports). The effective rate is `destinationAmount / amount` (or `accountAmount / amount`); the rate before fee is `destinationAmount / (amount − fee)` for a source-currency fee or `(destinationAmount + fee) / amount` for a destination-currency fee.
- **Account currency lock:** an account's currency cannot change once any transaction references it (400 naming `currency`).
- **Any currency is shareable:** shared-expense and settlement columns are `Decimal(38,18)`; shares and settlement amounts are exact decimal strings validated against the transaction/debt currency's minor units (`exceedsCurrencyPrecision`, 400 otherwise). All share, paid and outstanding arithmetic is `Prisma.Decimal` (precision 50, half-up, set in `db/prisma.ts`).

### Correction history

`updateTransaction` appends a `TransactionCorrection` row, in the same database transaction, only when a financial field changed (`type`, `amount`, `executionCurrency`, accounts, applied amounts, fee, `date`); `deleteTransaction` always appends a final row that survives the deletion. Rows are never updated or deleted, except by deleting their owner, and are scoped by `userId`.

### Transaction relationships

`TransactionRelation` links two transactions. Currently used only for `settlement_payment` — pairs the debtor and creditor settlement transactions. These links make settlement transactions queryable as a group and filter them from the "normal" transaction view.

**Related transactions.** `GET /transactions/:id` does not expose `TransactionRelation` rows (they point at the counterparty's transaction). It returns `relatedSettlements`, `relatedTransactions` and `settlementOrigin`, derived from the `SettlementRequest` chain and always scoped to the caller. An original shared expense the caller owns lists `relatedSettlements`: every settlement request of its participants (pending, rejected and approved, oldest first) with the counterparty as a public user, amount, status and dates, and `transaction` set only to the caller's own settlement transaction (null while unapproved). A settlement lists its original expense in `relatedTransactions` when the caller owns it (and an empty `relatedSettlements`), otherwise only a non-navigable `settlementOrigin` summary (title, total, currency, date, owner as public user). The viewed transaction itself and the counterparty's transaction are never included.

---

## Shared Expenses

A `SharedExpense` is created on an existing expense or income `Transaction`.

- `ownerUserId` is the user who paid (expense) or who is owed (income).
- `totalAmount` mirrors the transaction amount.
- `status`: `open` → `settled` (all participants paid) or `cancelled`.

### Participants

`SharedExpenseParticipant` — each participant has:
- `userId` (optional — can be a named non-registered person)
- `participantName` — owner-entered label for manual participants; app users use their live public identity
- `shareAmount` — what they owe
- `paidAmount` — what they've paid (incremented as settlements are approved)
- `status` — `pending` / `partial` / `paid`
- `acceptance` — `proposed` / `accepted` / `rejected`, independent of payment status

Sum of `shareAmount` across participants must not exceed the transaction amount; the remainder is the owner's own share.

### Ownership, allocation, acceptance and payment

The four independent sharing concepts are ownership/edit rights (only the owner changes structure), allocation/proposal (the owner proposes shares), acceptance/rejection (the participant consents), and settlement/payment (paid amounts and payment status). An allocation does not itself create an obligation. Group membership separately grants access to Group data; adding a Group member remains immediate and does not accept a share.

Other users appear only as `{ id, username, nickname, displayName }`, never email, phone, avatar or authentication identifiers. `displayName` is null for `username_only` and the name for `username_and_name`. Nickname is always public when set, optional and non-unique. Labels join nickname and visible name with ` · ` and append ` (@username)`, or show `@username` alone. Visibility governs only the private name. Own-profile reads retain private fields, nickname, username and visibility. User search matches exact username first, then case-insensitive username or nickname prefix, requires three characters, caps at ten, excludes self and blocks in either direction, and is limited per user.

Sharing is universal on owned expense/income transactions: Group membership is not required, and manual participants are supported. Blocked invitations fail with 400 "This user can't be invited." A non-member participant sees only the shared expense and transaction summary, without Group data, account, notes or personal category.

New app-user shares are proposed; manual shares are always accepted. Only the participant can accept or reject a proposed share; another caller gets 404 and a repeated response gets 400. Accepted shares alone count in debts, balances and settlement requests. Proposed shares appear in `awaitingAcceptance` for both sides; rejected shares appear in `rejectedShares` for the owner.

Raising an accepted share or flipping its debt direction proposes it again. Lowering a share or editing a title preserves acceptance. A rejected share is re-proposed only when its amount changes. Invitation/update and accept/reject notifications are deduplicated to one unread notification per recipient, expense and type, and suppressed for blocked senders.

### Atomic edits and settlement guards

The owner's transaction update can convert, edit or disable sharing atomically. Participant rows are diffed by id/userId, preserving payments and status; client payment fields are ignored. Duplicate conversion returns 409 "This transaction is already shared". Structural edits are owner-scoped in database queries.

The same guards apply to transaction updates and legacy shared-expense updates/deletes, with 400 field-addressable errors (409 for the accepted-or-paid guard below):

- A share cannot fall below paid amount plus pending settlement amounts.
- A settled allocation (accepted and fully paid) is immutable: no change of share, user, direction or acceptance, no removal, no new settlement request. Add an additional allocation instead.
- A share with a payment or pending request cannot be raised; the extra amount goes in an additional allocation line.
- Additional allocation lines: participant input may carry the row `id`. An id-less app-user input matches the user's only row; with several rows it needs an `id` (400 "participant id required"). A new line for a user who already has rows is allowed only when every existing row has payment activity (else 400 "Edit the existing allocation instead"). New lines start `proposed` with their own invitation. Accept/reject takes an optional `participantId`; without it all of the caller's proposed lines are answered.
- Removing a single participant requires zero payments and no pending request, and the share must not be accepted by an app user (409 "Ask the participants to reverse them first"; manual participants are always accepted and removable). This guard applies only to participant removal; deleting the whole shared expense and disabling sharing are not refused (see "Deleting settlements and shared expenses").
- Concurrency: settlement request creation runs in a Serializable transaction (conflict gives 409 "Please retry"); approval and direct settle use compare-and-set updates (409 on a concurrent change). Database uniqueness of one pending request per debt is not enforced without a migration.
- Disabling sharing and `DELETE /shared-expenses/:id` are never refused for accepted or paid shares or settlements: both run the same Serializable removal and notify the participants (a concurrent change gives 409 "Please retry"). No transaction of any user is touched.
- Expense/income direction changes and conversion to transfer are blocked by payments or pending requests; transfers cannot be shared.
- Allocated shares cannot exceed the transaction amount.

### Deleting the original transaction

`DELETE /transactions/:id` (REST, `/v1`, MCP) removes only the caller's transaction and the caller's own notifications about it, in one database transaction. It is never refused for payments or settlements. A linked shared expense is detached: the snapshot (`originType`, `originCurrency`, `originGroupId`, `originCategoryId`) is written and `transactionId` becomes null, while shares, accepted obligations, payments and settlements stay exactly as they were and the debt views show "Original transaction deleted". A pending request on a detached expense can still be approved from the snapshot. `sharedExpenseOrigin()` is the single read path for type, currency, group and category; viewers outside the Group get the snapshot Group and category hidden. A detached expense accepts only title and status edits (participant edits are 409). A settlement request whose debtor or creditor transaction is deleted keeps its status, the share stays paid, and `linkedTransactionDeletedAt` is set once; nothing is reversed and the counterparty's transaction is untouched.

### Blocking

Caller-scoped blocks are idempotent. Blocking rejects the blocker's proposed shares from the blocked owner, suppresses that sender's notifications, prevents invitations and hides both users from each other's search. Accepted obligations, payments, settlements and Group membership remain unchanged. Unblocking restores no rejected shares automatically.

### Debt direction logic

Located: `apps/api/src/modules/debts/utils/debtDirection.ts`

Debt direction depends on the transaction type:

| Transaction type | Debtor | Creditor |
|---|---|---|
| `expense` | Participant (`userId`) | Expense owner (`ownerUserId`) |
| `income` | Income owner (`ownerUserId`) | Participant (`userId`) |

For income shared expenses, the owner owes participants their allocated income. For expense shared expenses (e.g., dinner split), the owner paid and participants owe them.

Manual participants (`userId = null`) have `debtorUserId` or `creditorUserId` set to `null` — they are external and cannot participate in digital settlements.

`isDebtRelevantToUser(debt, userId)` — returns true if the user is the owner or participant.

---

## Debts

The debt view (`GET /debts`) returns:

- **iOwe** — accepted participations where `debtorUserId = userId` AND `outstandingAmount > 0`
- **owedToMe** — accepted participations where `creditorUserId = userId` AND `outstandingAmount > 0`
- **balances** — `iOwe`/`owedToMe` grouped by counterparty (`buildPersonBalances()` in `debts/utils/personBalances.ts`) into per-person summaries (`theyOweMeTotal`, `iOweThemTotal`, `netBalance`), sorted by largest absolute net balance first
- **pendingSettlementRequests** — `SettlementRequest` where `status = "pending"` AND user is debtor or creditor
- **approvedSettlementRequests** — approved requests where debtor is the current user (awaiting transaction registration)
- **awaitingAcceptance** — proposed shares, excluded from totals
- **rejectedShares** — rejected shares visible to the owner, excluded from totals
- **settledDebts** — accepted participations with `outstandingAmount = 0`
- **reversedSettlementDebts** — outstanding debts (also in `iOwe`/`owedToMe`) with at least one visible `reversed` settlement; a reversal makes the debt outstanding again, so `settledDebts` can never show it. The web "Settled History" tab lists these under "Reversed settlements"

`outstandingAmount = shareAmount - paidAmount`, in the debt's own `currency` (inherited from the underlying transaction). `pendingSettlementAmount` = sum of pending settlement requests for a debt (cannot submit a new request that exceeds `outstanding - pending`).

Each debt is also converted to the viewer's `preferredCurrency` at the live rate, returned as `outstandingAmountInPreferredCurrency` — `balances` totals are computed from this converted amount so debts in different currencies can be summed per counterparty.

---

## Settlement workflow

### Settlement request (debtor-initiated)

1. Debtor calls `POST /debts/:participantId/settlement-request`
2. Body: `{ amount, accountId, categoryId, accountAmount?, note?, paymentInfo? }`
   - `accountId` — debtor's payment account (expense transaction will be created here)
   - `categoryId` — debtor's expense category for the settlement
3. Validates: outstanding balance > 0, amount ≤ outstanding - pending, no duplicate pending request
4. Creates `SettlementRequest` with status `pending`
5. Notifies creditor: `settlement_requested` notification

### Settlement approval (creditor)

`POST /settlements/:requestId/approve`

Body: `{ accountId, categoryId, accountAmount?, expenseOffsetCategoryId? }`
- `accountId` — creditor's income account
- `categoryId` — creditor's income category
- `expenseOffsetCategoryId` — optional; if the original transaction was an expense, this links the income to offset that expense category

Approval always creates the debtor's expense and the creditor's income `Transaction` automatically; there is no optional or manual recording step. `planSettlementApproval` (`debts/services/settlementPlan.service.ts`) is the single validation/planning step shared by approval and `GET /settlements/:requestId/approval-preview` (REST and `/v1`, creditor only, read-only). The preview returns the creditor's own income Transaction in full and the debtor's expense only as role, amount, currency and "at approval" date rule, plus the debt before/after and `blockers` (`side: "you" | "requester"`, no ids); it never exposes the debtor's account, category or applied amount.

Rate lookups run first, then one database transaction does the rest and rolls back as a whole on any failure:
1. Re-runs the plan: direction still matches, the amount fits the remaining balance, the debtor's stored account and expense category and the creditor's account, category and offset category are active and owned (failures name the side, never ids; a debtor-side failure tells the creditor to reject and ask for a new request)
2. Claims the request (compare-and-set `pending` to `approved`; a loser gets 409) and compare-and-sets `SharedExpenseParticipant.paidAmount += amount`, recalculating `status`
3. Applied amounts are stated, never converted at a live rate: the debtor side uses `SettlementRequest.debtorAccountAmount` and the creditor side the approval's `accountAmount`, each required when that account's currency differs from the debt's `currency` (400 naming `accountAmount` otherwise) and equal to `amount` when it matches
4. Creates the debtor transaction (`type = "expense"`, date = approval time, account/category from the request) and the creditor transaction (`type = "income"`, account/category from approval, `expenseOffsetCategoryId` if applicable), the paired `settlement_payment` `TransactionRelation` rows, and links both ids on the request
5. Marks `SharedExpense.status = "settled"` when no participant is unpaid, in the same transaction
6. Notifies the debtor (`settlement_approved`, with transaction IDs) in the same transaction

A repeated approval of an approved request answers 409 "already approved"; concurrent approvals resolve to one winner (request and `paidAmount` compare-and-set, plus `@unique` transaction ids), so at most one pair exists. `POST /settlements/approve/batch` approves each entry as its own atomic approval and returns `results` per entry (`status: "approved"` with the settlement, or `"failed"` with `statusCode` and `error`), continuing after a failed entry. There is no MCP approve tool.

Settlement request data returned to a user (`/debts`, `/v1/debts`, approve, request, reject, delete responses) contains only that user's own account, category and transaction references: the creditor never receives `debtorAccountId`, `debtorAccountAmount`, `debtorCategoryId` or `debtorTransactionId`, and the debtor never receives the `creditor*` equivalents (`withSettlementPrivacy`).

### Rejection (creditor)

`POST /settlements/:requestId/reject`

1. Marks `SettlementRequest.status = "rejected"`
2. Notifies debtor: `settlement_rejected` notification

### Direct settlement (creditor)

`POST /debts/:participantId/settle`

Creditor manually marks the full debt as paid immediately (no settlement request flow), REST only. In one transaction it compare-and-sets `paidAmount` to the full `shareAmount` (status `paid`) and inserts an approved `SettlementRequest` for the outstanding amount with null accounts, categories and transaction ids, so the payment has a record that can be hidden or reversed later. Pending requests are left pending (they are never approved by a direct settle); a pending request that now exceeds the remaining balance fails approval with a 400 stating the remaining balance. The debtor is notified with `settlement_approved` and `settlement_payment_registration_needed` ("No transaction was created automatically and your account balances did not change; record the payment in your own ledger"). No `Transaction` or `TransactionRelation` is created, unlike request-based approval, which always creates both transactions; each user records a direct settlement in their own ledger if they want it to appear there. A manual (user-less) debtor has no user to own a request, so no row is recorded for it.

Approval never exceeds the remaining debt: a request above the remaining balance returns 400 ("exceeds the remaining balance of X", with a distinct message when it is 0) and its amount is never adjusted. A concurrent approve and direct settle serialize on the participant row; the loser gets 409 and rolls back.

### Hiding and reversing settlements, deleting shared expenses

Transactions are the only records of real money movement; `SharedExpense` and `SettlementRequest` are coordination records. Hiding a settlement, reversing one (except for the explicitly consented removal of an untouched own settlement transaction), deleting a shared expense and direct settle never create, modify or delete any `Transaction` or `TransactionRelation` of any user, and account balances are unaffected. Net worth `owedToMe`/`iOwe` shifts because `paidAmount` changes, without any account movement.

- **Hide settlement** (`DELETE /settlements/:id`, `/v1/settlements/:id`, MCP `delete_settlement`; audit names `settlement.delete` / `mcp.delete_settlement` keep their old spelling and now mean hide): either party may hide an approved, rejected or reversed settlement from their own history. One Serializable transaction sets only the caller's `hiddenByDebtorAt` or `hiddenByCreditorAt` (side derived from the row, idempotent). The debt, `paidAmount`, share and expense status, every transaction and relation, balances and the counterparty's view are unchanged, nobody is notified, and a settled debt still refuses a new payment request. 404 for a non-party; 409 for a pending request and while a reversal attempt is open. Hiding is applied at the projection boundary (`projectDebtForViewer` = redaction, `withSettlementPrivacy`, then `withoutHiddenSettlements`; `listDebts` also filters its approved-history query with `visibleToWhere`) and both `hiddenBy*At` fields never leave the API. The Related tab of a transaction still shows a hidden settlement.
- **Reverse settlement** (`POST /settlements/:id/reversal` with `{ removeMyTransaction }`, `POST /settlement-reversals/:id/{approve,reject,cancel}`, `GET /settlement-reversals`; `/v1` and MCP `request|approve|reject|cancel_settlement_reversal`, `list_settlement_reversals`): a separate two-party workflow over an applied approved settlement (direct settlements included). Each attempt is one `SettlementReversal` row (never reused); a unique `openSlot` allows one open attempt per settlement (a concurrent second request is 409). The request changes nothing financial: it records the requester's consent (and the `updatedAt` of their own transaction at that moment), clears both hide flags and notifies the counterparty. The counterparty approves with their own consent (`ownTransactionUpdatedAt` required when consenting), rejects, or the requester cancels; the wrong party gets 404. Approval is one Serializable transaction: claim the attempt, set the settlement `reversed` (compare-and-set), lower `paidAmount` by the snapshot amount (compare-and-set, recompute status), reopen a settled expense, verify both sides, delete only the verified and consented transactions through `deleteTransactionInTx` (the single delete path: correction row, link flags, notification cleanup), record per-side outcomes and notify the requester. A side's transaction is removed only when its link is intact and owned, no `TransactionCorrection` exists, its category equals the one stored on the request, no shared expense is attached, its `updatedAt` equals the consent snapshot, the `settlement_payment` relation exists (checked only when both ids are set) and its owner consented; otherwise it is kept with the first failing reason in the order `link_mismatch`, `corrected`, `category_changed`, `shared_expense_attached`, `modified_after_consent`, `relation_missing`, `not_consented`. Other outcomes: `already_deleted` (the side's transaction was deleted earlier) and `not_applicable` (direct settlement). A party sees only their own side's consent, outcome and keep reason. Deleting the expense (or unsharing) first marks open attempts `voided`; approved, rejected and cancelled attempts survive with a null settlement link and keep their snapshots, and stay listable. Reversed rows stay in both histories and the share is editable again because the guards derive from `paidAmount` and status.
- **Debts tabs**: Share Invitations, Outstanding Balances, Settlement Requests (pending settlement requests only, "Requests by me" and approvals), Reversal Requests (open and resolved reversal attempts, with approve, reject and cancel), Settled History, Shared Expenses.
- **Delete shared expense** (`DELETE /shared-expenses/:id`, `/v1/shared-expenses/:id`, MCP `delete_shared_expense`): owner only, otherwise 404, regardless of accepted, partially or fully paid shares or settlements. The cascade removes only participants and settlement requests; every transaction stays. Participants are notified with `shared_expense_updated`, counts in the message and no `sharedExpenseId`/`participantId`/`transactionId` metadata, so the notification opens `/debts`, which tolerates unknown ids. Disabling sharing on the transaction is the same operation.

Legacy limitations (pre-production policy, no backfill or cleanup): direct settles made before this change have no row and cannot be hidden or reversed; reversing a real approved row can reopen a debt whose legacy direct portion was paid (the floor guard prevents a negative `paidAmount`); rows with both account ids null classify as direct.

Known coupling: approval still creates the debtor expense, the creditor income and the `TransactionRelation` pair, and fails when account or category validation fails. Decoupling it is tracked in Odoo #202.

### Batch requests and approvals

`POST /debts/settlement-requests/batch` and `POST /settlements/approve/batch` accept an array of requests/approvals and process them sequentially, each reusing the single-item request/approval logic above.

---

## Credit cards

A credit card is an `Account` of type `credit_card`. There are no statement, payment or allocation tables: billing is a pure function of the card configuration, its ledger rows and `now` (`accounts/utils/creditCardBilling.ts`, `buildCardBilling`), exposed through `GET /accounts/:id/credit-card`, its `/v1` mirror and the MCP tool `get_credit_card`. The reminder service reuses the same calculator.

### Accounting and transaction semantics

- **One balance formula:** debt is a negative account balance. `transactionBalanceDelta` (extracted from `calculateAccountBalance`) gives each row's signed effect on the card, and both the balance and the billing use it. `metrics.balance` therefore equals the accounts-list balance.
- **Charges:** an expense on the card, or a transfer out of it, increases debt. Expenses classified `interest` are charges reported as confirmed interest.
- **Credits:** a transfer into the card (a payment from another account) and any income on the card reduce debt. A transfer into a card is a repayment, not income.
- **Imports:** a pending `ProviderImportedTransaction` is staging and affects nothing; once booked it is an ordinary ledger row. Card income needs no category on import.

### Classification (`creditCardKind`)

An optional label, validated in `prepareTransactionInput` so every write path (web, `/v1`, MCP, notification models, import) enforces it: `payment`, `refund` or `cashback` on card income, `interest` on a card expense. A `refund` requires `expenseOffsetCategoryId`, so it reduces Net Expenses through the existing reimbursement offset. Null on card income means "other credit". The label never changes a balance or a billing figure; it only feeds the credits breakdown and reports.

### Periods, windows and carry-forward

Periods are half-open intervals in the card's `billingTimeZone`, computed with `Intl` (`creditCardCycle.ts`): period N is [`close(N-1)`, `close(N)`), where `close` is the start of the day after the (clamped) closing day. The due date is `day_of_next_month` or `days_after_closing`; the whole due day counts as on time. Validation keeps `due(N) <= close(N+1)`.

**Period overrides.** The owner can override the closing date and the due date of any period from the first up to the open one (`PATCH /accounts/:id/credit-card/periods/:key`, `key` = `YYYY-MM` of the default closing month). `closingDateOf`/`dueDateOf` return the override when present, so every figure uses the effective dates through the same calculation; the next period starts the day after the effective closing, and a due date without its own override follows the effective closing under `days_after_closing`. Writes are validated by `validateCycleSequence` over the period and its two neighbours (closings strictly increase and `close(N) < due(N)`; a due date may fall after the next closing because boundaries and payment deadlines are independent, and a closing edit never changes a stored due date; only a default `days_after_closing` due without its own override follows its closing), as is a default-cycle change against all existing overrides; nothing is clamped or dropped silently. Editing closed or paid periods is allowed: an override never writes a ledger row, payment or balance, so the figures of the period, the previous period's payment window and the next period's start are simply recomputed, and resetting an override restores the exact earlier figures. Reminder dedupe keys use the closing date, so moving a closing date can allow one more reminder for that period.

- **Closing debt** is the balance at the boundary (`max(0, -B(close(N)))`), so it already includes earlier debt and everything paid or refunded before closing, each counted once.
- **Window allocation:** every credit dated in window N ([`close(N)`, max(`close(N+1)`, `due(N)`))) counts toward period N, at most once. When `due(N)` is after `close(N+1)`, a credit in the overlap also counts toward N+1, which is right because N+1's closing debt already contains N's unpaid remainder. `remaining = max(0, closingDebt - credits)`; `onTimeRemaining` counts only credits before the due instant.
- **Carry-forward:** the next closing debt already contains the unpaid remainder, so the amount currently owed is the latest closed period's `remaining`, never a sum. Older unpaid periods stay `overdue` as history.
- **Status:** `open`, `pending`, `partially_paid`, `paid`, `paid_late` (settled but after the due date) or `overdue`.

### Reporting: Gross and Net

Card income and transfers into cards are excluded from income totals (`nonCardIncomeWhere` in `reports/utils/reportFilters.ts`) in the summary, category, cashflow, financial-overview savings-rate and `/transactions/summary` reports, so a card payment is not income. `offsetReportWhere` is unchanged, so a classified card refund still lowers Net Expenses. The report summary adds `creditCardCredits` (card repayments and card income with a per-kind breakdown), identical in Gross and Net modes. Users without cards see unchanged totals. Net worth treats card debt as a liability; the credit limit is never wealth.

### Syncfy lifecycle

Syncfy accounts are typed by `normalizeAccountType`, which matches debit before card, so a "Debit Card" is never a credit card. A synced credit card needs the cycle fields configured by the user before billing appears. Provider rows stay pending until booked; booking a card credit creates income on the card with no category, a card charge creates an expense.

### Interest estimate

When `annualInterestRate` is set and `onTimeRemaining > 0`, the estimate is `rate / 100 / 365 x sum of end-of-day debt` over the local days of the payment window (days after `now` use current debt), rounded to the currency's minor units. While before the due date it is a projection and `avoidAmount` is the amount to pay to avoid it. Limitations: simple daily interest on a 365-day year, the grace period assumed lost on the whole balance, no tax, no installment, promotional or deferred-interest balances; without a rate it is `unavailable`. It is never stored; confirmed interest is a `creditCardKind: interest` expense. Results are estimates, not issuer statements.

### Reminders

See "Notifications" below and `docs/NOTIFICATION_MODELS.md`.

---

## Reports

Located: `apps/api/src/modules/reports/services/read.service.ts`, `reports/utils/reportCurrency.ts`, `reports/utils/categoryChartRows.ts`, and `transactions/utils/transactionCalculations.ts`.

### Report currency

Each report resolves a single `targetCurrency` (`resolveReportCurrency()`): the caller's explicit `filters.currency`, or else the user's `preferredCurrency` (falling back to `"USD"`). Transactions are stored (and, for the summary/category reports, grouped by Prisma `groupBy`) per their own `executionCurrency`; each currency's subtotal is then converted to `targetCurrency` at the live exchange rate and summed (`collapseCurrencySums()` / `sumCurrencyRows()` in `read.service.ts`, `convertAmount()` in `reportCurrency.ts` for the cashflow report). Every report response includes the resolved `currency` alongside its figures.

### Summary

- `totalGrossIncome` — sum of all income transactions
- `totalNetIncome` — sum of income excluding expense-offset income (`expenseOffsetCategoryId = null`)
- `totalGrossExpenses` — sum of all expense transactions
- `totalExpenseReimbursements` — sum of income transactions that have `expenseOffsetCategoryId`
- `totalNetExpenses` = `totalGrossExpenses - totalExpenseReimbursements`
- `currentBalance` = `totalGrossIncome - totalGrossExpenses` (always gross, regardless of `amountMode`)
- `reportIncome` / `reportExpenses` — `filters.amountMode` (`"net"`, the default, or `"gross"`) selects between the net and gross totals above
- `reportBalance` = `reportIncome - reportExpenses`

Transfers are excluded from all summary calculations.

### Category report

Groups transactions by `(categoryId, type, executionCurrency)`, then collapses to `targetCurrency`. Separately aggregates:
- Expense reimbursements per expense category (from income transactions with `expenseOffsetCategoryId`)
- Income offset amounts per income category (from income transactions with `expenseOffsetCategoryId`)

Net expense = gross expense - reimbursements. Net income = gross income - income offsets. `filters.amountMode` selects which figure each row displays and which rows are included (`prepareCategoryChartRows()` in `categoryChartRows.ts` — e.g. in `"gross"` mode a category with only reimbursements and no gross expense is dropped). Rows are chart-ready: sorted by displayed total descending, with a display color/label attached.

### Monthly cashflow

`calculateMonthlyCashflow(transactions, filters?)` in `transactionCalculations.ts` — a pure function operating on whatever `amount` it's given. The caller (`getMonthlyCashflowReport()`) first converts every transaction's `amount` from its own `executionCurrency` to `targetCurrency` (`convertAmount()`), so the amounts this function sums are already in the report's target currency.

Groups by `YYYY-MM` in `filters.timeZone` (default UTC; see "Date and time"). For each month:
- `grossIncome` — sum of income
- `incomeOffsets` — income with `expenseOffsetCategoryId`
- `netIncome` = `grossIncome - incomeOffsets`
- `grossExpenses` — sum of expenses
- `expenseReimbursements` — income with matching `expenseOffsetCategoryId` (filtered by `filters.categoryIds`)
- `netExpenses` = `grossExpenses - expenseReimbursements`
- `income` = `grossIncome` (alias)
- `expenses` = `grossExpenses` (alias)
- `balance` = `grossIncome - grossExpenses`

The route layer then adds `reportIncome`/`reportExpenses` per row, selected by `filters.amountMode` the same way as the summary report. Transfers are excluded from cashflow. Category filters apply to both `categoryId` and `expenseOffsetCategoryId`.

### Financial overview

`GET /reports/financial-overview?timeZone=` (`reports/services/financialOverview.service.ts`), shown in the Profile General tab. Both metrics are in the user's `preferredCurrency` (USD fallback) and are computed independently: a failure in one returns `{ status: "error" }` for it while the other is still returned.

- **Net worth (estimate)** = values of non-archived accounts + outstanding amounts owed to me − outstanding amounts I owe. Investment and crypto accounts always use their holdings aggregate, including zero when empty (see [Holdings and valuations](#holdings-and-valuations)); other accounts use their transaction-derived balance. A holding without a value is listed in `excluded` as `<account> · <code or name>` and makes the result partial; the account's known subtotal still counts. Only **accepted** shares count (`isCountedShare()`); proposed shares are reported as `awaitingAcceptance` (a count) and are never added. Items whose exchange rate is unavailable are left out and listed in `excluded`, with `partial: true`.
- **Savings rate** = (net income − net expenses) / net income × 100 for the previous complete calendar month in `timeZone`, using the monthly-cashflow net figures. Statuses: `ok`, `no_data` (no income/expense rows that month), `unavailable_income` (net income ≤ 0) and `unavailable_rate` (a conversion failed).
- `disclosures` explain the estimate: `archived_balance_excluded`, `rates_missing`, `past_month_current_rates` (past months converted at current rates), `cross_currency_effects`, `investment_without_holdings` (`investment`/`crypto` accounts without holdings count as zero), `synced_balances` and `crypto_usdt_as_usd` (a counted holding uses a Binance USDT quotation, converted as USDT = USD).

---

## Holdings and valuations

`investment` and `crypto` accounts can hold positions (`Holding`: `kind` `fiat` | `crypto` | `stock` | `etf` | `other`, nullable `code`, optional `name`/`unit`, exact `quantity`). Uninvested cash is a `fiat` holding. **Their value always equals the sum of known holding values**. An empty account has value zero, `status: "empty"` and `holdingCount: 0`. Transaction-derived balances retain their API compatibility meaning but never contribute to these account types' presented value or net worth. Bank, cash and credit-card valuation is unchanged.

Investment accounts accept all five holding kinds. Crypto accounts accept only crypto; incompatible stored holdings remain visible, valued and counted, but updates are rejected and removal is allowed. Investment → crypto is rejected while any non-crypto holding exists; crypto → investment is allowed. Changing to a non-holding type requires removing all holdings.

Transfers and income preserve the ledger; they do not edit holdings. Purchases and sales are manual holdings edits, including any cash position. Between a transfer and a corresponding holdings edit, net worth can temporarily decrease.

**Valuation precedence** (`accounts/utils/holdingValuation.ts`, one function used by the holdings endpoint, `GET /accounts` and net worth): `fiat` at par → manual override (`manualUnitPrice`, in its own currency) → market quotation (crypto: Binance `{CODE}USDT` via the existing `getCryptoUsdtPrice`, quoted in `USDT`; provider-linked stock/ETF: the stored Twelve Data quote, see below) → missing (`unsupported`, `price_unavailable`, `rate_unavailable`). Every value is converted into the account currency with the existing `getExchangeRate`. Missing values are `null`, never 0; the account aggregate is the known subtotal with `status: "partial"`. Holding values are summed exactly and rounded once to the account currency's minor units.

Unlinked stock/ETF and other assets use manual pricing only; no Binance lookup is attempted, and an absent manual price yields `unsupported`. Their manual price cannot be cleared. Only `other` accepts a unit and requires a non-null name; it has no code. Crypto manual pricing can be cleared to resume Binance pricing. Fiat is always at par.

### Provider-linked securities (stock and ETF)

A `stock` or `etf` holding created with `exchange` (ISO 10383 MIC) and `quoteCurrency` (typically from `GET /currencies/securities`, `/v1` or MCP `search_securities`) is **provider-linked**: priced from the shared `SecurityQuote` of its `(code, exchange)` listing through Twelve Data (REST, `Authorization: apikey` header). Without those fields it stays an unlinked, manually priced holding. The listing fields are immutable. An account holds each `(kind, code, exchange)` once and each unlinked `(kind, code)` once.

- **Valuation:** the same precedence as crypto: manual override, then the stored quote (`source: market`, valued at `quotedAt`, in the quote's own currency converted by `getExchangeRate`), else `price_unavailable`. A quote whose currency differs from the holding's `quoteCurrency` is never used. Reads (holdings, accounts, net worth, `/v1`, MCP) never call the provider. Each holding reports `marketQuote` (`price`, `currency`, `quotedAt`, `checkedAt`, `stale`, `failureReason`), also while a manual price overrides it.
- **Refresh triggers (no scheduler, no refresh button):** `POST /accounts/:id/holdings/refresh` (the web Holdings tab calls it once per mount, ownership-scoped, returns the GET body), and after a holdings save that creates a linked holding without a manual price or clears a linked holding's manual price (best effort, bounded to about 8 seconds, never fails the save). Quantity-only edits, reads and search never refresh.
- **Due and dedup:** a listing is due when its `nextAttemptAt` has passed (a new row is due at once); listings whose holdings all have manual prices are not refreshed. An atomic `updateMany` claim moves `nextAttemptAt` two minutes ahead, so concurrent requests, accounts, users and processes send one provider request per listing. After a success the next attempt is `SECURITIES_QUOTE_REFRESH_MINUTES` (60) later when the provider reported the market open, else `SECURITIES_QUOTE_CLOSED_RECHECK_MINUTES` (240); trading hours are never assumed.
- **Credit budget:** every provider call, search included, first reserves a credit in `ProviderCreditWindow` per minute (`TWELVE_DATA_CREDITS_PER_MINUTE`, 6) and per UTC day (`TWELVE_DATA_CREDITS_PER_DAY`, 600) through conditional updates that cannot overshoot, under the Basic plan's 8/min and 800/day. A full minute budget releases the claim and ends the pass; a full day budget records `quota_exhausted` until 00:00 UTC. A provider 429 marks the minute window full for every process.
- **Failures:** the stored price, currency, `quotedAt` and `checkedAt` never change. `rate_limited` waits for the next minute, `quota_exhausted` until 00:00 UTC, `plan_restricted` (for example `XMEX` on Basic), `not_found`, `invalid_quote` and `currency_mismatch` 24 hours, `unavailable` backs off from 15 minutes to 6 hours. A success clears the failure.
- **Stale:** `marketQuote.stale` is true when the latest attempt failed, or when at the last check the market was open and `checkedAt - quotedAt` exceeded twice the refresh interval (`isQuoteStale` in `currencies/providers/twelveData/utils/`). A closing price while the market is closed is not stale. A stale quote still counts in totals; only the label changes.
- **Search:** `GET /currencies/securities?q=` (authenticated, 30 per user per minute) returns `{ available, results }`, limited to equity and ETF types, supported currencies and the ticker rule, cached in memory for one hour (500 entries). It is `available: false` without a key, on provider failure or when the budget is spent. No securities catalog exists.
- **Licensing:** the Twelve Data Basic plan is for personal and internal use. Showing prices to other users in production, or any commercial use, needs a plan with display rights; this is a release gate. Prices may be delayed or end-of-day and are never labeled real-time.

**Freshness policy:** cash and the identity USDT market quote carry `valuedAt: null`; other known valuations carry `valuedAt`, the time of its last successful update (manual entry time, or the Binance price list's fetch time). Time never invalidates or flags a value: there are no stale thresholds, timers or badges. When a Binance refresh fails, the existing price cache keeps serving the last successfully fetched list with its original fetch time, for every crypto conversion; it throws only if nothing was ever fetched. The UI shows "Last updated: <date time>" unobtrusively (tooltip on hover, focus and tap; secondary label in stacked rows).

---

## Notifications

Notifications are created by calling `createNotifications()` (`notifications/services/create.service.ts`) whenever significant domain events occur:

| Event | Type | Who receives |
|---|---|---|
| Group member added | `group_member_added` | New member |
| Share proposed | `shared_expense_invited` | App-user participant |
| Proposal materially changed | `shared_expense_updated` | App-user participant |
| Share accepted / rejected | `shared_expense_accepted` / `shared_expense_rejected` | Owner |
| Debt created | `debt_owes_money` / `debt_owed_money` | Debtor / Creditor |
| Settlement requested | `settlement_requested` | Creditor |
| Settlement approved | `settlement_approved` | Debtor |
| Settlement rejected | `settlement_rejected` | Debtor |
| Settlement payment needed | `settlement_payment_registration_needed` | Debtor |
| Provider transactions pending | `provider_transactions_pending` | Transaction owner |

The `provider_transactions_pending` notification is upserted (one per user, updated with current count). It is automatically marked read when all pending imported transactions are resolved.

Navigation targets for notifications are computed in `apps/web/src/layout/utils/notificationTarget.ts` → `notificationTarget()`.

### Credit card reminders

`notifications/services/creditCardReminders.service.ts` runs in the notification worker's maintenance (every minute) over every active, fully configured card, reusing `loadCardEntries` and `buildCardBilling`. For the latest closed period it creates `credit_card_period_closed` (closing debt > 0), `credit_card_payment_due_soon` (due in 0-3 days, remaining > 0), `credit_card_period_partially_paid` (credits > 0, remaining > 0) and `credit_card_period_paid` (closing debt > 0, remaining 0). For the most recent period whose due day has ended it creates `credit_card_payment_overdue` when remaining and the current card debt are both > 0. Each carries the dedupe key `cc:<type>:<accountId>:<closingDate>` (no amounts), unique per user in the database, so reruns, concurrent workers and later history edits never resend an event. Only the card owner is notified; archived cards are skipped.

### Account net contributions

Account lists expose informational `contributions` for investment and crypto accounts, and `null` for other types. Only transfers count: incoming transfers use the recorded `destinationAmount`; outgoing transfers use the recorded `accountAmount`, including its fee effect. Self-transfers, income, expenses and initial balances never count. A deleted counterpart account does not disqualify a transfer. A missing relevant amount is excluded without estimation and increments `excludedCount`; `transferCount` counts included transfers.

`incoming`, `outgoing` and `net` (incoming minus outgoing) use exact decimal arithmetic and are each rounded once to the account currency's minor units. These are historical native amounts recorded when each transfer was saved; current exchange rates never revalue them. Contributions are computed from current transaction rows, so edits replace amounts, deletions remove contributions and reverse transfers reduce net. Contributions never enter holdings valuation, totals or net worth.
