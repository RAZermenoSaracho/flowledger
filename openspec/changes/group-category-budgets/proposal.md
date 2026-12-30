## Why

Group members cannot limit or follow what a group spends per category; #148 budgets are personal only. A group also has no currency, so its figures follow each viewer's preference. Odoo task #294, proposal approved by the owner with two decisions: count every expense filed in group categories, and give the group an explicit currency.

## What Changes

- An optional group currency on the General tab, set by group admins only, on the web, REST, `/v1` and MCP. It never converts or rewrites a stored amount.
- A group admin sets, changes or clears a monthly limit on an active group expense category through the existing category update. Every member sees progress. The group budget is the sum of the limits.
- Every expense filed in the group counts, shared or not. Members see totals only, and are told so where they file an expense and on the budget.
- The existing budget read takes an optional `groupId`; no new endpoint or MCP tool.
- The Group summary, and reports filtered to exactly one group, default to the group currency.
- Not included: alerts (#273), past months, rollover, a group time zone, currency history.

## Capabilities

### New Capabilities

- `group-currency`: the group's currency setting and where it applies.

### Modified Capabilities

- `category-budgets`: adds group limits and group progress.

## Impact

One migration (`Group.currency`, table `GroupCategoryBudget`; no backfill); groups, categories and reports services; shared group and budget schemas; Group General and Categories tabs, transaction forms, Reports page; MCP tool descriptions; `docs/domains/transactions/categories.md`, `docs/domains/reports.md`, `docs/domains/sharing/README.md`, `docs/api/`, `docs/architecture/data-model.md`. Builds on #295 (`net-shared-expense-reporting`), which merges first.
