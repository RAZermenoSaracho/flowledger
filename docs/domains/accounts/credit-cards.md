# Credit cards

A credit card is an `Account` of type `credit_card`. There are no statement, payment or allocation tables: billing is a pure function of the card configuration, its ledger rows, the per-period overrides (dates and the [confirmed statement amount](#confirmed-statement-amount)) and `now` (`accounts/utils/creditCardBilling.ts`, `buildCardBilling`), exposed through `GET /accounts/:id/credit-card`, its `/v1` mirror and the MCP tool `get_credit_card`. The reminder service reuses the same calculator.

## Accounting and transaction semantics

- **One balance formula:** debt is a negative account balance. `transactionBalanceDelta` (extracted from `calculateAccountBalance`) gives each row's signed effect on the card, and both the balance and the billing use it. `metrics.balance` therefore equals the accounts-list balance.
- **Charges:** an expense on the card, or a transfer out of it, increases debt. Expenses classified `interest` are charges reported as confirmed interest.
- **Credits:** a transfer into the card (a payment from another account) and any income on the card reduce debt. A transfer into a card is a repayment, not income.
- **Imports:** a pending `ProviderImportedTransaction` is staging and affects nothing; once booked it is an ordinary ledger row. Card income needs no category on import.

## Classification (`creditCardKind`)

An optional label, validated in `prepareTransactionInput` so every write path (web, `/v1`, MCP, notification models, import) enforces it: `payment`, `refund` or `cashback` on card income, `interest` on a card expense. A `refund` requires `expenseOffsetCategoryId`, so it reduces Net Expenses through the existing reimbursement offset. Null on card income means "other credit". The label never changes a balance or a billing figure; it only feeds the credits breakdown and reports.

## Periods, windows and carry-forward

Periods are half-open intervals in the card's `billingTimeZone`, computed with `Intl` (`creditCardCycle.ts`): period N is [`close(N-1)`, `close(N)`), where `close` is the start of the day after the (clamped) closing day. The due date is `day_of_next_month` or `days_after_closing`; the whole due day counts as on time. Validation keeps `due(N) <= close(N+1)`.

**Period overrides.** The owner can override the closing date and the due date of any period from the first up to the open one (`PATCH /accounts/:id/credit-card/periods/:key`, `key` = `YYYY-MM` of the default closing month). `closingDateOf`/`dueDateOf` return the override when present, so every figure uses the effective dates through the same calculation; the next period starts the day after the effective closing, and a due date without its own override follows the effective closing under `days_after_closing`. Writes are validated by `validateCycleSequence` over the period and its two neighbours (closings strictly increase and `close(N) < due(N)`; a due date may fall after the next closing because boundaries and payment deadlines are independent, and a closing edit never changes a stored due date; only a default `days_after_closing` due without its own override follows its closing), as is a default-cycle change against all existing overrides; nothing is clamped or dropped silently. Editing closed or paid periods is allowed: an override never writes a ledger row, payment or balance, so the figures of the period, the previous period's payment window and the next period's start are simply recomputed, and resetting an override restores the exact earlier figures. Reminder dedupe keys use the closing date, so moving a closing date can allow one more reminder for that period.

- **Closing debt** is the balance at the boundary (`max(0, -B(close(N)))`), so it already includes earlier debt and everything paid or refunded before closing, each counted once.
- **Window allocation:** every credit dated in window N ([`close(N)`, max(`close(N+1)`, `due(N)`))) counts toward period N, at most once. When `due(N)` is after `close(N+1)`, a credit in the overlap also counts toward N+1, which is right because N+1's closing debt already contains N's unpaid remainder. `remaining = max(0, closingDebt - credits)`; `onTimeRemaining` counts only credits before the due instant.
- **Carry-forward:** the next closing debt already contains the unpaid remainder, so the amount currently owed is the latest closed period's `remaining`, never a sum. Older unpaid periods stay `overdue` as history.
- **Status:** `open`, `pending`, `partially_paid`, `paid`, `paid_late` (settled but after the due date) or `overdue`.

## Confirmed statement amount

Banks can allocate transactions around a closing date differently from FlowLedger. For any closed period the owner can store the **bank-reported amount required to avoid interest**: the figure printed on the statement, before payments made after closing. It is not the minimum payment. **Enter the amount printed on the statement; payments dated after closing are subtracted automatically.** It is one nullable column on the period's override row, set and reset (`null`) through the same `PATCH` as the dates, on web, `/v1` and MCP (`update_credit_card_period`).

```
required(N)  = statementAmount(N) ?? closingDebt(N)
remaining(N) = max(0, required(N) - credits(N))
onTime(N)    = max(0, required(N) - onTimeCredits(N))
paid         = required(N) = 0 or onTime(N) = 0
carried(N)   = closingDebt(N) - statementAmount(N)        (signed; null when not confirmed)
currentPeriodAmount = -balance - remaining(latest closed)  (signed, never clamped)
```

- **Ledger untouched:** no row or balance is created or changed, so debt, available credit, utilization, net worth and reports are identical with or without it.
- **Calculated figure kept:** `closingDebt` stays the calculated value and is shown next to the confirmed one; `current` returns `closingDebt`, `statementAmount`, `carriedForward` and `currentPeriodAmount`, and `current.remaining + current.currentPeriodAmount` always equals the total owed.
- **Payments:** recorded before or after the entry, they reduce it the same way.
- **No carry chain:** later closing debts are ledger balances and already contain whatever was not paid.
- **Limits:** 0 or more, at most the card currency's decimals. It may exceed the calculated or total debt; `currentPeriodAmount` is then negative and labelled as more billed than recorded (it is also negative for a credit balance or for payments dated after the statement, each labelled as such). The open period rejects it (`400`), and the account currency cannot change while one is stored, unless the account stops being a card, which deletes it.
- **Stability:** later ledger, closing-day and date-override changes keep the stored value on the same `YYYY-MM` period. A stored amount is always visible and resettable: a period that is open again returns it on the open row, not applied until it closes, and a month with a stored amount stays listed even after the transactions that created it are deleted.
- **Double subtraction:** a refund or payment that the bank already deducted from the printed amount, but that FlowLedger dates after closing, is subtracted twice. Date it inside the period, or enter the printed amount plus that credit.

## Reporting: Gross and Net

Card income and transfers into cards are excluded from income totals (`nonCardIncomeWhere` in `reports/utils/reportFilters.ts`) in the summary, category, cashflow, financial-overview savings-rate and `/transactions/summary` reports, so a card payment is not income. `offsetReportWhere` is unchanged, so a classified card refund still lowers Net Expenses. The report summary adds `creditCardCredits` (card repayments and card income with a per-kind breakdown), identical in Gross and Net modes. Users without cards see unchanged totals. Net worth treats card debt as a liability; the credit limit is never wealth.

The group page summary (REST, `/v1` and MCP group detail) follows the same rule: card income tagged to a group is not group income. Every reimbursement filed there (income with `expenseOffsetCategoryId`, on a card or any other account) reduces the group's net expenses and is not group income.

## Deleting a card

Deletion unlinks the card's transactions. Its income rows and the transfers into it are marked `fromDeletedCard` (rows of a settlement keep their `updatedAt`), and every income total treats an unlinked row with that mark, or with a `creditCardKind`, as a card credit, not income. The kind stays while the row has no account; assigning it an account (for a transfer, a destination) or changing its type clears the mark and makes it follow that account's rules. Marked rows stay in `creditCardCredits`. Deleting any account also keeps its currency on the rows (see [Reports](../reports.md)). Rows of other users and account balances do not change. Card income unlinked before this rule existed is recognised only when it had a kind: a row without one cannot be told apart from ordinary unlinked income and is left as it is. Transfers into a card deleted before the mark existed cannot be told apart from other transfers and stay out of `creditCardCredits`.

## Syncfy lifecycle

Syncfy accounts are typed by `normalizeAccountType`, which matches debit before card, so a "Debit Card" is never a credit card. A synced credit card needs the cycle fields configured by the user before billing appears. Provider rows stay pending until booked; booking a card credit creates income on the card with no category, a card charge creates an expense.

## Interest estimate

When `annualInterestRate` is set and `onTimeRemaining > 0` (which follows the confirmed statement amount when one is stored), the estimate is `rate / 100 / 365 x sum of end-of-day debt` over the local days of the payment window (days after `now` use current debt), rounded to the currency's minor units. While before the due date it is a projection and `avoidAmount` is the amount to pay to avoid it. Limitations: simple daily interest on a 365-day year, the grace period assumed lost on the whole balance, no tax, no installment, promotional or deferred-interest balances; without a rate it is `unavailable`. It is never stored; confirmed interest is a `creditCardKind: interest` expense. Results are estimates, not issuer statements.

## Reminders

See [Notifications](../notifications/README.md#credit-card-reminders) and [Notification models](../notifications/notification-models.md#credit-card-reminders).
