## Why

A budget or report figure must be checkable by hand (#300 step 3). "Show records" (#295) covered expense categories in net mode only; group budgets and income categories had nothing, and rounded rows could differ from their total without saying so.

## What Changes

- "How is this calculated?" (the renamed "Show records") on personal budgets, group budgets and every report category, income and gross mode included.
- A group budget lists the viewer's own records and one "Other members' records" amount that cannot be opened.
- Each breakdown says whose records it counts, sums exact amounts per currency and converts each sum once, and shows an explicit "Rounding" line only for cents.
- "All group spending" and "Outside budget limits" open the same way; "All budgets" and "Group budget" say they are the sum of the cards.
- Settlement records left out are listed.
- `GET /reports/category-records` adds `recordType`, `scope=group`, `outsideBudgets`, `scope`, `rounding`, `reconciled`, `settlements` and `currencies` (web, `/v1`, MCP).

Out of scope: report summary cards, cashflow months (later steps).

## Impact

- Additive API change. No database change, no stored figure, no new page.
- Privacy: the other members' amount is an aggregate, as the group budget already is; with few members it can reveal one person's sum.
