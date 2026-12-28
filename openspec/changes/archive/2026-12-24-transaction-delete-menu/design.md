## Context

`RecordCard` renders actions inline when they take under 40% of the card width, unless `actionsDisplay="menu"`. `TransactionsPage` passes `onSettled` to close the dialog and never reads `deleteTransaction.error`; `TransactionDetailPage` already does.

## Decisions

- One prop on `TransactionRow`; `RecordCard` is not changed.
- The dialog closes only on success and shows `deleteTransaction.error.message` in a `role="alert"` region, so the error is visible however far down the row is. Cancel and reopening reset the mutation; Cancel and Escape are ignored while the request is in flight.
- Edit stays in the menu here; #138 removes it once the card is clickable.

## Risks / Trade-offs

- Delete takes one more click. That is the intent.
