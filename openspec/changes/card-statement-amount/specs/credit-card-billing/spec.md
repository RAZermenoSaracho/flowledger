## ADDED Requirements

### Requirement: Confirmed statement amount

The owner SHALL be able to store, per card and closed billing period, the bank-reported amount required to avoid interest. It is the statement figure before payments made after closing, and is not the minimum payment. There SHALL be at most one value per card and period, identified by the same `YYYY-MM` key as date overrides: a new value replaces it and `null` removes it.

It SHALL be a decimal string of 0 or more with at most the card currency's fraction digits and 20 integer digits. It MAY exceed the calculated closing debt or the total debt. Setting it on the open period, on a period outside the card's periods, or with an invalid value SHALL be a 400; another user's account or a non-card account SHALL be a 404. An account currency change SHALL be rejected while an amount is stored, unless the same change leaves `credit_card`, which deletes it.

Storing or removing it SHALL NOT create, change or delete any ledger row or balance, and SHALL NOT change debt, available credit, utilization, net worth or reports. Removing it SHALL restore exactly the earlier response. Later ledger, closing-day or date-override changes SHALL keep the stored value and recalculate everything else; a period that is open again returns it without applying it. A month with a stored amount SHALL stay listed, and `null` SHALL be accepted for every stored row.

#### Scenario: Bank amount below calculated
- **WHEN** a closed period has calculated debt 15000, 3000 is purchased after closing, and the owner enters 10000
- **THEN** remaining is 10000, the current-period amount is 8000, debt stays 18000, closing debt still reads 15000 and carried forward reads 5000

#### Scenario: Payments before and after entry
- **WHEN** 4000 is paid in the window, before or after 10000 is entered
- **THEN** remaining is 6000, the current-period amount is 8000 and debt is 14000

#### Scenario: Overpayment
- **WHEN** 12000 is paid against a confirmed 10000 in that example
- **THEN** the period is `paid`, the current-period amount is 6000 and debt is 6000

#### Scenario: Bank amount above calculated
- **WHEN** the owner enters 17000, and then 20000, with calculated 15000 and debt 18000
- **THEN** carried forward is -2000 and then -5000, the current-period amount is 1000 and then -2000, and debt stays 18000

#### Scenario: Zero
- **WHEN** the owner enters 0
- **THEN** the period is `paid`, remaining is 0 and the current-period amount equals the debt

#### Scenario: Consecutive periods
- **WHEN** 10000 is paid, the next period closes with calculated debt 8000, 1000 is purchased afterwards, and 7000 is entered for it
- **THEN** its remaining is 7000, the current-period amount is 2000, debt is 9000, and the earlier period still reads `paid` with 10000

#### Scenario: Repeated edits and reset
- **WHEN** 10000, then 12000, then 9000 are entered and then reset
- **THEN** one value is stored at each step, remaining follows the last one, and after reset the response equals the one before any entry

#### Scenario: Ledger changes after entry
- **WHEN** a 500 purchase backdated into the confirmed period is added
- **THEN** closing debt reads 15500, the confirmed amount and remaining stay 10000, carried forward reads 5500 and debt rises by 500

#### Scenario: Closing day changed
- **WHEN** the card's closing day changes after an amount is stored
- **THEN** the amount stays on the same `YYYY-MM` period and that period's calculated figure follows its new dates

#### Scenario: Period open again
- **WHEN** the closing day moves so that a confirmed month is open again
- **THEN** the open row returns the amount, no figure uses it, and it can be reset

#### Scenario: Transactions deleted
- **WHEN** the only transaction that made a confirmed month exist is deleted
- **THEN** the month stays listed with its amount, and resetting it is accepted

### Requirement: Statement and current-period figures

Each period SHALL include `statementAmount` and `carriedForward` (closing debt minus statement amount, signed), both null when not confirmed, and `closingDebt` SHALL remain the calculated figure. `current` SHALL include the latest closed period's `closingDebt`, `statementAmount` and `carriedForward`, and `currentPeriodAmount` = total balance owed (signed) minus that period's remaining. All SHALL be exact decimal strings and identical on web, `/v1` and MCP.

#### Scenario: Figures add up
- **WHEN** a configured card with at least one closed period is read
- **THEN** `current.remaining` plus `current.currentPeriodAmount` equals the negated balance

## MODIFIED Requirements

### Requirement: Payments, credits and remaining obligation

For each closed period N, the system SHALL derive these figures from transactions dated within its payment window:
- **credits** = the `destinationAmount` of transfers into the card, plus the `accountAmount` of all card income, whatever its classification;
- **required amount** = the period's confirmed statement amount when one is stored, else its closing debt;
- **remaining to avoid interest** = max(0, required amount − credits);
- **on-time remaining** = the same figure, using only the on-time part of the window.

A transaction SHALL count at most once within any single period's window. A credit dated after `close(N+1)` and before `due(N)` reduces both period N's and period N+1's remaining amount, because closing debt N+1 includes whatever N left unpaid. Purchases and transfers out within the window SHALL NOT increase that period's remaining amount.

Every credit SHALL reduce the obligation equally. Credits SHALL also be broken down, for information only, into transfers, external payments, refunds, cashback and other credits. A credit dated in the window counts toward that period even when it refunds a purchase made after closing.

#### Scenario: Partial payment
- **WHEN** the conditions are:
  - limit 30000;
  - closing debt 10000;
  - 2000 of purchases after closing, so current debt is 12000;
  - a debit account holding 20000 transfers 6000 to the card inside the window
- **THEN** the debit account holds 14000, debt is 6000, and available credit is 24000; the period shows credits 6000 (transfers 6000), remaining 4000 and `partially_paid`; and no expense or income is added

#### Scenario: Full payment with newer purchases
- **WHEN** 10000 is transferred inside the window instead
- **THEN** the period is `paid` with remaining 0, and debt is the 2000 of newer purchases

#### Scenario: External payment
- **WHEN** a 6000 card income classified `payment` is recorded inside the window
- **THEN** the period shows credits 6000 (external payments 6000) and remaining 4000, exactly as the transfer did

#### Scenario: Refund after closing
- **WHEN** a 1000 refund and a 50 cashback are recorded inside the window of a 10000 period
- **THEN** the period shows credits 1050 (refunds 1000, cashback 50) and remaining 8950

#### Scenario: Overpayment
- **WHEN** 15000 is transferred to a card owing 12000 with closing debt 10000
- **THEN** the period is `paid`, debt is 0, and the credit balance is 3000

#### Scenario: Cross-currency payment
- **WHEN** a USD account transfers 300 USD to an MXN card with `destinationAmount` 5400
- **THEN** credits rise by 5400 MXN, using the persisted amount without any rate lookup

#### Scenario: Payment inside the overlap of two statements
- **WHEN** period N closes with debt 1000 and is due after the next closing, period N+1 closes with debt 1500, and 1000 is paid after `close(N+1)` and before `due(N)`
- **THEN** period N shows credits 1000, remaining 0 and `paid`, period N+1 shows credits 1000 and remaining 500, and no period counts that payment more than once

### Requirement: Status and carry-forward

The status of each period SHALL be derived:
- `open`: the current period, not yet closed;
- `paid`: the required amount is 0, or on-time remaining is 0;
- `paid_late`: remaining is 0 but on-time remaining was greater than 0;
- `pending`: before the due boundary, with remaining greater than 0 and no payment or credit yet;
- `partially_paid`: before the due boundary, with remaining greater than 0 after some payment or credit;
- `overdue`: on or after the due boundary, with remaining greater than 0. A later period with its own closing debt does not end this status.

Unpaid debt SHALL stay in the ledger and appear in later closing debts. The remaining amount of an older period SHALL be shown as history, carried into later periods, and SHALL never be asked for. No transaction SHALL be created to carry it forward. The current amount owed SHALL be the latest closed period's remaining figure, never a sum across periods.

#### Scenario: Multiple unpaid periods without double counting
- **WHEN** the following happens on one card:
  - period A closes 2027-01-20 with debt 10000;
  - 4000 is paid on 2027-02-01;
  - a 3000 purchase is made on 2027-02-05;
  - no other payment is made by 2027-02-20;
  - 9000 is paid on 2027-03-01
- **THEN** the periods show:
  - A: credits 4000, remaining 6000, `overdue`;
  - B (closing 2027-02-20): closing debt 9000, that is the 6000 carried plus the 3000 new; credits 9000, remaining 0, `paid`;
  - the 9000 payment counts only toward B, the current amount owed is never 6000 + 9000, and total credits of 13000 equal the 10000 plus 3000 charged

#### Scenario: Overdue
- **WHEN** a card has closing day 31 and rule `days_after_closing` 20, and its period closing 2027-01-31 (due 2027-02-20) has 6000 remaining at 2027-02-21 00:00 local time
- **THEN** the period is `overdue`, and a 6000 payment on 2027-02-25 makes it `paid_late`

### Requirement: Per-period date overrides

The owner SHALL be able to override, independently, the closing date and the payment due date of any billing period from the first period up to and including the open one. Overrides SHALL be persisted, are, together with the confirmed statement amount, the only billing input stored besides the card configuration, and SHALL NOT be changed by recalculation, reads, new periods or imports.

- A period is identified by the `YYYY-MM` of its default closing date, which stays stable when an override moves its effective dates.
- A period without an override uses the card's default cycle. The default cycle settings stay unchanged and keep applying to periods without overrides.
- The period after an overridden one SHALL start the day after the overridden closing date, so periods never overlap or leave gaps.
- A due date without its own override follows the effective closing date under `days_after_closing` and keeps its calendar rule under `day_of_next_month`.
- Setting a date to null SHALL restore that date's default.

#### Scenario: Override moves the closing date
- **WHEN** a card closes on day 20 and the period closing 2026-11-20 is overridden to close 2026-11-23
- **THEN** that period ends 2026-11-23, the next period starts 2026-11-24, and a purchase on 2026-11-22 belongs to the overridden period instead of the next one

#### Scenario: Due override is independent
- **WHEN** only the due date of the period closing 2026-11-20 is overridden to 2026-12-18
- **THEN** its closing date, its start and the adjacent periods are unchanged, and its on-time window ends 2026-12-18

#### Scenario: Overrides survive default changes and new periods
- **WHEN** the card's closing day is changed from 20 to 15 while the period closing 2026-11-20 has an override
- **THEN** that period keeps its overridden dates, periods without overrides use day 15, and the next period starts the day after the effective closing

#### Scenario: Reset
- **WHEN** the owner sets the closing date of an overridden period to null
- **THEN** the period closes on its default date, and a period with no remaining override and no confirmed amount has no stored row

#### Scenario: Short month and year boundary
- **WHEN** a card with closing day 31 has the period closing 2027-01-31 overridden to 2027-02-02
- **THEN** the following period starts 2027-02-03 and closes 2027-02-28, and the December 2026 period keeps its start, end, due date and closing debt (only its window-derived figures, such as the interest estimate window, follow the moved closing)

### Requirement: Override endpoint and response flags

`PATCH /accounts/:id/credit-card/periods/:key` SHALL require authentication and ownership of a `credit_card` account, accept `closingDate`, `dueDate` (`YYYY-MM-DD` or null) and `statementAmount` (decimal string or null), at least one field, and return the updated period. Another user's account or a non-card account SHALL return 404. Each period of `GET /accounts/:id/credit-card` SHALL include `key`, `endAdjusted`, `dueAdjusted`, `defaultEnd` and `defaultDue`.

#### Scenario: Concurrent edits
- **WHEN** two requests that are each valid but jointly invalid run at the same time
- **THEN** the validation and write run in one Serializable transaction, at most one succeeds, the other is a 400 or a 409 "retry", and the stored sequence is always valid

#### Scenario: Not the owner
- **WHEN** another user patches the period
- **THEN** the response is 404 and nothing changes

#### Scenario: Flags
- **WHEN** only the due date of a period is overridden
- **THEN** it reports `dueAdjusted` true, `endAdjusted` false, and both defaults
