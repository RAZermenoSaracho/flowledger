## Why

Group members cannot limit or follow what a group spends per category; #148 budgets are personal only. Odoo task #294.

## What Changes

- A group admin sets, changes or clears a monthly limit on an active group expense category through the existing category update (web, REST, `/v1`, MCP). Every member sees progress.
- The group budget is the sum of the category limits. Spending in unbudgeted or no category is shown apart.
- The existing budget read takes an optional `groupId`; no new endpoint or MCP tool.
- Progress on the Group's existing Categories tab. No new page or setting.
- Not included: alerts (#273), past months, rollover, a group currency or time zone setting.

## Capabilities

### Modified Capabilities

- `category-budgets`: adds group limits and group progress.

## Impact

One migration (new table `GroupCategoryBudget`, no backfill); categories and reports services; `categoryBudgetsQuerySchema`; Group Categories tab; MCP tool descriptions; `docs/domains/transactions/categories.md`, `docs/domains/reports.md`, `docs/api/`, `docs/architecture/data-model.md`. Depends on #295 merging first.
