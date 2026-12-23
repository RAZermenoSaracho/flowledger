## Context

`RecordCard` renders actions inline when they take under 40% of the card width, unless `actionsDisplay="menu"`. `TransactionsPage` passes `onSettled` to close the dialog and never reads `deleteTransaction.error`; `TransactionDetailPage` already does.

## Decisions

- One prop on `TransactionRow`; `RecordCard` is not changed.
- Render `deleteTransaction.error.message` with `role="alert"` above the list, using the same classes as the Form View's delete error. The next delete attempt clears it (TanStack mutation state).
- Edit stays in the menu here; #138 removes it once the card is clickable.

## Risks / Trade-offs

- Delete takes one more click. That is the intent.
