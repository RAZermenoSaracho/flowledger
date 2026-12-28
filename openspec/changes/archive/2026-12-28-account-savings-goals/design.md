## Context

`listAccounts` already returns `currentBalance` and, for investment and crypto accounts, `holdingsValuation` (the value net worth uses). `updateAccount` already refuses a currency change once transactions reference the account.

## Decisions

- **Storage:** `Account.goalAmount Decimal? @db.Decimal(38,18)` and `goalDate DateTime? @db.Date`. Migration `add_account_savings_goal`: two nullable columns, no backfill. One goal per account is structural, so the same money can never back two goals, and no allocation or FX rule is needed. The account name is the goal name.
- **Rejected:** a `SavingsGoal` model with allocations. Add it when users need several goals in one account or one goal over several accounts.
- **Writes:** `updateAccountSchema` only gains `goalAmount` (positive decimal string or null, currency precision) and `goalDate` (date or null). A date without an amount, or a goal on a credit card, is 400. MCP `update_account` inherits both.
- **Clearing:** changing the type to credit card or changing the currency clears the goal, unless the same request supplies a new amount for a non-card (the date is then kept).
- **Read:** `listAccounts` adds `goal: { target, targetDate, current, remaining, percent, requiredPerMonth, reached, overdue, partial } | null`, computed in the service with `Decimal`, amounts as decimal strings.
  - `current`: holdings value for investment and crypto, else balance.
  - `remaining = max(0, target - current)`; `percent` is clamped to 0 at the low end and may exceed 100.
  - `requiredPerMonth = remaining / max(1, months)`, rounded up to currency precision, where months is the calendar month difference from today (profile time zone) to the target date. Null without a date, when reached, or when overdue.
  - `partial`: holdings valuation `partial`. An `empty` holdings account shows current 0, also partial.
  - Not current: `holdingsValuation.outdatedAsOf`, the single label of the holdings total the goal measures (owner: partial or outdated values are labelled).
- **Archived account:** `goal` is null while archived; values are kept and return on restore. **Deleted account:** the goal goes with the row.

## Owner decision

One goal per account (target amount and optional date), kept simple, with no projections or planning engine. `requiredPerMonth` is the only derived figure: a division, not a forecast.

## Risks

- Synced balances can be stale; the account page already shows sync state.
- Investment progress moves only when holdings or prices change, not on transfers. The goal section says so.
