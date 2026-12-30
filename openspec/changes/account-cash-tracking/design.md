## The figure

```
cash shown = stored cash holding quantity (the opening cash)
           + Σ transactionBalanceDelta(row, account) for the user's rows on the account with date >= cashTrackingFrom
```

`transactionBalanceDelta` is the function account balances already use, over `accountAmount` / `destinationAmount`, which are in the account currency. So only the cash holding whose code is the account currency moves; cash in other currencies stays manual.

The sum is added in `valueAccountHoldings`, the one place holdings are valued. Account list, holdings read, net worth, asset allocation and savings goals follow without their own change.

## Why computed, not written

Editing, deleting, back-dating, importing, settling and correcting a transaction need no new code and cannot drift: the next read is right. `TransactionCorrection` keeps recording transaction edits and deletions as today.

## Start date

Sent as a calendar date, stored as the instant that day starts in the user's time zone at the time of saving.

- Rows before it never count. Whatever they did is already inside the opening cash.
- Editing a row's date across the start moves it in or out. A back-dated row before the start changes nothing; after it, it counts.
- Rows dated in the future count, as they do in account balances.
- Changing the start keeps the opening cash; the page shows the resulting cash before saving.
- Switching off writes the cash shown into the holding and clears the column, so no figure moves.

## Typing the cash

On the tracked holding, `quantity` means "my cash now", on read and on write. The server stores `quantity - movements` as the opening cash, so a client that reads and sends the same number changes nothing. Reads add `openingQuantity` (on this holding only).

## History

Turning on, off, changing the date and typing the cash each append an entry through `recordOpeningBalanceChange` (keyed by account id), with the opening cash before and after and a new reason: `cash_tracking` or `cash_edit`. They appear in the account's existing `openingBalance.changes`.

## Counted once

A holding account's value is the sum of its holdings; its ledger balance (`currentBalance`, `initialBalance`) is already excluded from net worth, allocation and goals. Tracking changes one holding's quantity and adds nothing beside it. A transfer from a bank lowers the bank and raises that quantity, so net worth does not move.

The remaining risk is the user's: cash typed today that already includes a transfer dated on or after the start. The form says so and shows each counted record.

## Linked banks

`balanceAsOf` and the #302 adjustment act on `initialBalance`, which holding accounts do not use for value, so the two do not interact. Imported rows count like any other row by their date.

## Schema

`Account.cashTrackingFrom DateTime?`. No backfill, no constraint, no change to existing columns.

**Rollback:** older code ignores the column and shows the stored opening cash, so tracked accounts would show less or more than before the rollback until redeployed. Nothing is lost.

## Later releases

8.4+ add a trade's cash effect as one more term of the same sum, and their "never below zero" rule checks it.

## Limits

A transaction saved while the user is typing the cash may be counted on top of the typed figure; the breakdown shows it.
