# Debts and settlements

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


## Money owed back

When `paidAmount` exceeds `shareAmount`, the excess is owed back: `debtPosition` swaps debtor and creditor, `outstandingAmount` is the absolute difference and the share's status is `partial`. A return uses the same flows. The party owing it requests a settlement, which approval or reversal applies with the opposite sign (`settlementSign`: a request whose debtor is the debt's natural creditor lowers `paidAmount`), and both records carry the settlement mark, so they are never income or expense. The person owed can instead record it as already returned (direct settlement) or keep it (direct settlement with `keep`, noted on the request). Nothing in the app lowers a paid share yet; share corrections will.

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
- `expenseOffsetCategoryId` — deprecated and ignored: both created records are marked and count in [no total](../reports.md#settlement-records)

Approval always creates the debtor's expense and the creditor's income `Transaction` automatically; there is no optional or manual recording step. `planSettlementApproval` (`debts/services/settlementPlan.service.ts`) is the single validation/planning step shared by approval and `GET /settlements/:requestId/approval-preview` (REST and `/v1`, creditor only, read-only). The preview returns the creditor's own income Transaction in full and the debtor's expense only as role, amount, currency and "at approval" date rule, plus the debt before/after and `blockers` (`side: "you" | "requester"`, no ids); it never exposes the debtor's account, category or applied amount.

Rate lookups run first, then one database transaction does the rest and rolls back as a whole on any failure:
1. Re-runs the plan: direction still matches, the amount fits the remaining balance, the debtor's stored account and expense category and the creditor's account and category are active and owned (failures name the side, never ids; a debtor-side failure tells the creditor to reject and ask for a new request)
2. Claims the request (compare-and-set `pending` to `approved`; a loser gets 409) and compare-and-sets `SharedExpenseParticipant.paidAmount += amount`, recalculating `status`
3. Applied amounts are stated, never converted at a live rate: the debtor side uses `SettlementRequest.debtorAccountAmount` and the creditor side the approval's `accountAmount`, each required when that account's currency differs from the debt's `currency` (400 naming `accountAmount` otherwise) and equal to `amount` when it matches
4. Creates the debtor transaction (`type = "expense"`, date = approval time, account/category from the request) and the creditor transaction (`type = "income"`, account/category from approval), both marked `isSettlement`, the paired `settlement_payment` `TransactionRelation` rows, and links both ids on the request
5. Marks `SharedExpense.status = "settled"` when no participant is unpaid, in the same transaction
6. Notifies the debtor (`settlement_approved`, with transaction IDs) in the same transaction

A repeated approval of an approved request answers 409 "already approved"; concurrent approvals resolve to one winner (request and `paidAmount` compare-and-set, plus `@unique` transaction ids), so at most one pair exists. `POST /settlements/approve/batch` approves each entry as its own atomic approval and returns `results` per entry (`status: "approved"` with the settlement, or `"failed"` with `statusCode` and `error`), continuing after a failed entry. There is no MCP approve tool.

Settlement request data returned to a user (`/debts`, `/v1/debts`, approve, request, reject, delete responses) contains only that user's own account, category and transaction references: the creditor never receives `debtorAccountId`, `debtorAccountAmount`, `debtorCategoryId` or `debtorTransactionId`, and the debtor never receives the `creditor*` equivalents (`withSettlementPrivacy`).

### Rejection (creditor)

`POST /settlements/:requestId/reject`

1. Marks `SettlementRequest.status = "rejected"`
2. Notifies debtor: `settlement_rejected` notification

### Withdrawal (sender)

`POST /settlements/:requestId/withdraw`, the `withdraw_settlement` MCP tool, and "Withdraw" under Debts, Settlement Requests, "Requests by me".

1. Only the debtor who sent the request, only while it is `pending`; anyone else gets 404, a resolved request 409
2. Marks `SettlementRequest.status = "withdrawn"` with the same pending claim approve and reject use, so only one wins (approving or previewing a withdrawn request answers 409)
3. Notifies the creditor (`settlement_withdrawn`) in the same transaction
4. No transaction or debt change; the amount can be requested again at once. No account or category is read, so a request whose category, group or account was deleted or archived can still be withdrawn

### Direct settlement (creditor)

`POST /debts/:participantId/settle`

Creditor manually marks the full debt as paid immediately (no settlement request flow), via REST, the `settle_debt_directly` MCP tool, and the web: on a person's debt page (Debts, Outstanding Balances, open the person) "They Owe Me" and "I Owe Them" are tabs (one table at a time, "They Owe Me" first when it has debts). Every debt row in both tabs has a "View shared expense" link to `/debts/shared-expenses/<sharedExpenseId>` (hidden when the id is absent; an unviewable or deleted target shows the record view's not-found state), and "Request Selected" sits at the far right of the batch row on large screens like "Settle Selected". Under "They Owe Me" the creditor selects debts with an outstanding amount (row checkboxes and a "Select all" header checkbox that covers only those rows) and activates "Settle Selected"; a confirmation lists the debts ("Record that these debts were paid to you? No transactions are created.", noting that pending requests stay pending). The web then calls the endpoint once per debt, sequentially, so each call is its own atomic transaction and a repeated settle fails with no remaining balance rather than settling twice. It reports "N settled" and, for any failure, "N settled, M failed" with each failed debt's title and the API message; failed debts stay selected for a retry. Selection is disabled for the debtor and for a fully paid debt. In one transaction it compare-and-sets `paidAmount` to the full `shareAmount` (status `paid`) and inserts an approved `SettlementRequest` for the outstanding amount with null accounts, categories and transaction ids, so the payment has a record that can be hidden or reversed later. Pending requests are left pending (they are never approved by a direct settle); a pending request that now exceeds the remaining balance fails approval with a 400 stating the remaining balance. The debtor is notified with `settlement_approved` and `settlement_payment_registration_needed` ("No transaction was created automatically and your account balances did not change; record the payment in your own ledger"). No `Transaction` or `TransactionRelation` is created, unlike request-based approval, which always creates both transactions; each user records a direct settlement in their own ledger if they want it to appear there. A manual (user-less) debtor has no user to own a request, so no row is recorded for it.

Approval never exceeds the remaining debt: a request above the remaining balance returns 400 ("exceeds the remaining balance of X", with a distinct message when it is 0) and its amount is never adjusted. Direct settle and approval each run in one Serializable transaction (the shared expense's `settled` update commits inside it), so a concurrent approval, direct settle, reversal approval or expense deletion makes the loser re-run automatically (up to 3 attempts, after a short randomized pause; direct settle, approval and the shared-expense and transaction deletes opt in because they re-read everything inside the transaction) and answer 409 "please retry" only when contention persists (400 when the re-run finds no remaining balance, or 404 once the debt is gone) with no partial writes; after any race `paidAmount` equals the sum of applied settlements.

### Batch requests and approvals

`POST /debts/settlement-requests/batch` and `POST /settlements/approve/batch` accept an array of requests/approvals and process them sequentially, each reusing the single-item request/approval logic above.
