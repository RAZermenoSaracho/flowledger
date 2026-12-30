# Consistent report totals (#300 step 1)

## Why

The same records could show different totals: three expenses of 1.00 at rate 1.1549 were 3.46 in the summary (added, then converted) and 3.45 in the cashflow and savings rate (converted row by row). The transaction list and summary also ignored the client's time zone, so API clients could get a different month than the reports.

## What changes

- **One rounding rule**: a figure part (expenses, refunds, others' shares, own shares; income likewise) is added per source currency, converted once and rounded once. A net figure is the sum of its rounded parts, which is what the category records already list.
- **One time zone rule**: request `timeZone`, else the profile zone, else UTC. `GET /transactions` and `/transactions/summary` (and `/v1`) accept `timeZone` like the reports and MCP already do. A group's budget month still follows the group's zone.

## Inventory

Changed:

| Place | Was | Now |
|---|---|---|
| Report summary | shares converted per category; net income converted apart from gross | parts once; net income = gross − offsets |
| Monthly cashflow | every row and share converted | per month, part and currency |
| Savings rate | every row and share converted | same calculation as cashflow |
| Category report, group budget | one conversion per bucket | unchanged figures; the shared helper now guarantees it |
| Group page totals | one conversion per offset category | per part |
| Recurring estimate | every share converted | shares of a charge added per currency |
| Transaction list and summary | profile zone only | request zone too |

Already right: category records (each line once), category and group budgets (from the category totals), card credits (same helper), transaction summary (per currency, once), asset allocation (per currency and kind), holdings (exact sum, rounded once), all report date filters and month bucketing (half-open local days), personal and group budget months, recurring days.

Left alone:
- Net worth, debt lists and person balances: they add per-record values that the screens list one by one; their lines must keep adding up to their total (step 6).
- Totals the screen adds from several rounded rows (categories, months, recurring items): each row is its own figure, so their sum can differ from a once-converted total by a cent per part. Removing that needs unrounded API values or cent allocation: owner decision.
- Transaction list values and summary: stored values by design, not report rates.
- Card periods, goals, reminders: the card's billing zone and the account's own currency by design.

No stored data changes, no migration.
