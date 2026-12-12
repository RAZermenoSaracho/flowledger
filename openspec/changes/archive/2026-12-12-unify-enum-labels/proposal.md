## Why

Status and type enums reach users as raw lowercase values ("open", "pending") or through ad-hoc `.replace("_", " ")` plus CSS `capitalize`, which only replaces the first underscore and varies per screen. `formatEnumLabel()` already exists in `apps/web/src/utils/enumLabels.ts`.

## What Changes

- Shared-expense list item and group labels, settlement request cards, imported-transaction status badges, account sync provider/status/connection labels and provider account types render through `formatEnumLabel()`.
- Debt `statusLabel()` returns "Settled", "Settlement pending (partial)", "Settlement pending (full)" or the humanized status; the debt search status field and chips use the same text.
- CSS `capitalize` removed from the affected enum text; long labels wrap (`break-words`) instead of overflowing.

## Capabilities

### New Capabilities

### Modified Capabilities
- `list-view`: enum values shown in list rows render as human-readable labels.

## Impact

- `apps/web/src/pages/{Debts,SharedExpenses,Accounts,Transactions}` components, utils and their tests. No API, schema or data change.
