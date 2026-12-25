# Design

## Context

Billing is a pure read-time projection (`accounts/utils/creditCardBilling.ts`, `buildCardBilling`), used by the billing endpoint (web, `/v1`, MCP `get_credit_card`) and the reminder worker. Accounts list, net worth, reports and Dashboard use only the ledger balance.

- `closingDebt(N) = max(0, -balance at close(N))`: cumulative, so an unpaid part of N is already inside every later closing debt.
- `credits(N)`: transfers in and card income dated in [`close(N)`, max(`close(N+1)`, `due(N)`)).
- `remaining(N) = max(0, closingDebt - credits)`; `current` shows the latest closed period's remaining.
- Periods are identified by `monthIndex` of the default closing month; `CreditCardPeriodOverride` already stores one row per `(accountId, monthIndex)` with owner scoping, cascade deletes, removal when the account stops being a card, and Serializable writes.

There is no "current-period debt" figure today; only total debt and the closed period's remaining.

## Decisions

### 1. Store one value, derive everything

Add `statementAmount Decimal(38,18)?` to `CreditCardPeriodOverride`. A row exists while any of `closingDate`, `dueDate`, `statementAmount` is set. A separate table would duplicate the key, ownership, lifecycle and write path.

```
required(N)  = statementAmount(N) ?? closingDebt(N)
remaining(N) = max(0, required(N) - credits(N))
onTime(N)    = max(0, required(N) - onTimeCredits(N))
paid         = required(N) = 0 or onTime(N) = 0
carried(N)   = closingDebt(N) - statementAmount(N)        (signed; null when not confirmed)
currentPeriodAmount = -balance - remaining(latest closed)  (signed, never clamped)
```

`closingDebt` keeps its meaning (calculated). No carry is stored and no period reads another's amount, so there is nothing to chain, orphan or double count.

### 2. The entered amount is the statement figure

It is what the bank printed for the closed period, before payments made after closing. Credits dated in the payment window reduce it, whether recorded before or after it is entered, so the order of the two does not matter. Payments made before closing are already in the balance on both sides.

### 3. Period identity

The amount is keyed by the same `monthIndex` as date overrides, never by a closing date. Changing the closing day or a date override recalculates the period's calculated figure and leaves the amount on the same statement month. A stored amount is always visible and resettable. A period that becomes open again returns it on the open row, not applied until it closes. A month with a stored amount stays in the listed periods (it lowers the first-period bound) even after the transactions that created it are deleted, and `null` is accepted wherever a row is stored.

### 4. Later ledger changes

The amount stays; calculated, carried, current and total follow the ledger. Nothing is auto-reset: the bank's statement does not change when the user corrects a record.

### 5. Signs, zero and limits

- Accept a decimal string >= 0 with at most the card currency's fraction digits and 20 integer digits.
- `0` means nothing is required: the period is `paid`.
- Above the calculated debt is allowed (the bank billed some post-closing charges): carried is negative. Above the total debt is also allowed; `currentPeriodAmount` is then negative and labelled as such. Rejecting it would not remove the case: later edits or deletions can produce it.

### 6. Which periods

Any closed period from the first one. Setting an amount on the open period is a 400; `null` is accepted wherever the date edit is. Only the latest closed period changes the current figures; an older one changes its own status and the overdue reminder.

### 7. Writes

Reuse `updateBillingPeriodOverride` and `PATCH /accounts/:id/credit-card/periods/:key`, adding `statementAmount` (absent = unchanged, `null` = reset). One row and an upsert inside the existing Serializable transaction: repeated edits replace, concurrent edits end with one value or a 409. Ownership stays in the query (`id`, `userId`, `type`).

An account currency change is rejected while an amount is stored (unless the same change leaves `credit_card`, which deletes it), because the amount would change meaning (today it is rejected only once transactions exist).

### 8. Surfaces

- Response: each period gets `statementAmount` and `carriedForward` (string or null); `current` gets `closingDebt` (calculated, so the tab can show it beside the confirmed amount on any page), `statementAmount`, `carriedForward` and `currentPeriodAmount`. All exact strings.
- `/v1`: mount the same route with `write` scope and audit `account.credit-card.period.update`.
- MCP: write tool `update_credit_card_period` calling the same service with the same schema fields.
- Web: in the periods table, the "Debt at closing" cell shows the calculated figure and lets a closed period enter the bank amount (same pattern as `BillingPeriodDateCell`), with a "Confirmed by you" badge, the difference and a reset. The Credit card tab marks the amount to avoid interest as confirmed and adds a "Current period" figure.
- Interest estimate: `avoidAmount` follows the required amount; the daily-balance estimate still uses the real ledger balance.

## Owner decisions (task #236, approved)

- The entered amount is the original bank statement amount required to avoid interest, before later payments.
- Amounts above total debt are accepted when financially valid, with a clearly labelled negative current-period amount.
- Web, API and MCP stay in parity; all earlier financial invariants are preserved.

## Worked examples

Card closes on the 20th. At closing the balance is -15,000; 3,000 of purchases follow. Before any entry: required 15,000, current 3,000, total 18,000.

| Case | Statement | Paid after closing | Remaining | Current | Total debt | Carried |
|---|---|---|---|---|---|---|
| Owner case | 10,000 | 0 | 10,000 | 8,000 | 18,000 | 5,000 |
| Partial payment | 10,000 | 4,000 | 6,000 | 8,000 | 14,000 | 5,000 |
| Paid before entry, then entered | 10,000 | 4,000 | 6,000 | 8,000 | 14,000 | 5,000 |
| Overpayment | 10,000 | 12,000 | 0 (paid) | 6,000 | 6,000 | 5,000 |
| Bank higher than calculated | 17,000 | 0 | 17,000 | 1,000 | 18,000 | -2,000 |
| Bank higher than total debt | 20,000 | 0 | 20,000 | -2,000 | 18,000 | -5,000 |
| Zero | 0 | 0 | 0 (paid) | 18,000 | 18,000 | 15,000 |
| Edited 10,000 -> 12,000 -> 9,000 | 9,000 | 0 | 9,000 | 9,000 | 18,000 | 6,000 |
| Reset | none | 0 | 15,000 | 3,000 | 18,000 | none |
| Backdated 500 purchase added after entry | 10,000 | 0 | 10,000 | 8,500 | 18,500 | 5,500 |
| 2,000 purchase of the period deleted | 10,000 | 0 | 10,000 | 6,000 | 16,000 | 3,000 |

Two consecutive periods: N confirmed at 10,000 and paid in full (total 8,000). N+1 closes with a calculated 8,000 (the carried 5,000 plus 3,000). A 1,000 purchase follows (total 9,000). The bank asks 7,000: remaining 7,000, current 2,000, total 9,000, carried 1,000. N still reads 10,000 paid; resetting N+1 gives remaining 8,000 and current 1,000.

If N were not paid instead, N would show `overdue` with 10,000, and N+1's calculated debt would be the whole 18,000, as today.

## Risks

- A wrong entry hides a real obligation until reset: the calculated figure and the difference stay visible.
- A closing-day change can shift which transactions the month's calculated figure covers: the difference shows it.
- Reminders already sent are not retracted (dedupe keys carry no amounts, as today).

## Migration

`ALTER TABLE "CreditCardPeriodOverride" ADD COLUMN "statementAmount" DECIMAL(38,18);` generated with `prisma migrate dev` during implementation. Additive, no backfill, no data reset. Rollback: previous code ignores the column, and an amount-only row reads as an empty date override.
