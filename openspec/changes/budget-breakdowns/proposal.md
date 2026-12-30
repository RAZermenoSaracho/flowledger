## Why

A budget or report figure must be checkable by hand (#300 step 3). "Show records" (#295) covered expense categories in net mode only; group budgets and income categories had nothing, and rounded rows could differ from their total without saying so.

## What Changes

- "How is this calculated?" (the renamed "Show records") on personal budgets, group budgets and every report category, income and gross mode included.
- A group budget lists the viewer's own records and one "Other members' records" amount that cannot be opened.
- Each breakdown says whose records it counts and shows an explicit "Rounding" line when the shown amounts differ from the shown total by cents.
- `GET /reports/category-records` adds `recordType`, `scope=group`, `scope` and `rounding` (web, `/v1`, MCP).

Out of scope: budget totals ("All budgets", group total, unbudgeted and all group spending), report summary cards, cashflow months (later steps).

## Impact

- Additive API change. No database change, no stored figure, no new page.
- Privacy: the other members' amount is an aggregate, as the group budget already is; with few members it can reveal one person's sum.
