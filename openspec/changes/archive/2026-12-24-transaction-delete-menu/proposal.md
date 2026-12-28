## Why

Transaction rows show a destructive Delete button inline whenever it fits (Odoo #219), and a failed delete from the list is silent: the dialog closes and nothing is said.

## What Changes

- Transaction rows always put their actions in the three-dot menu (`RecordCard actionsDisplay="menu"`, which already exists).
- A failed list delete keeps the confirmation dialog open and shows the server message there.
- No change to the confirmation dialog, API or deletion rules.

## Capabilities

### New Capabilities

### Modified Capabilities

- `list-view`: placement and error feedback of the transaction row's Delete action.

## Impact

`apps/web/src/pages/Transactions/components/TransactionRow.tsx`, `TransactionsPage.tsx` and their tests. Web only. Merges before #138, which edits the same two files.
