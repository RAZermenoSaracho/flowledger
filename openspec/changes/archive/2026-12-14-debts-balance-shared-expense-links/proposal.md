## Why

In a person's balance detail, "Request Selected" (I Owe Them) is not right-aligned like "Settle Selected" (They Owe Me), and outstanding balance rows give no way to open the Shared Expense they come from. Odoo #230.

## What Changes

- "Request Selected" aligns to the far right of the action row on large screens (same as "Settle Selected"); on small screens it stays full width.
- Each row in both "They Owe Me" and "I Owe Them" shows a "View shared expense" link to `/debts/shared-expenses/<sharedExpenseId>`, using the debt's real id. The link is omitted when the debt has no id; a deleted or unviewable target shows the existing not-found state.
- Web only: `sharedExpenseId` is already in the debts payload. No API, schema, migration or MCP change.

## Capabilities

### Modified Capabilities
- `debts-views`: balance detail rows link to their Shared Expense; batch action alignment.

## Impact

`apps/web/src/pages/Debts/components/DebtTable.tsx`, `PersonDebtDetail.tsx`, their tests, and `docs/domains/sharing/debts-and-settlements.md`.
