## Context

No recurrence field or series exists. Transactions have a name, gross amount, currency, date and optional category.

## Detection rule

Over `expense` transactions of the last 12 months:
1. Group by normalized name (lowercased, trimmed, whitespace collapsed) and execution currency.
2. Keep the latest consecutive run whose local-date gaps are 25 to 35 days and whose amounts are within 10% of the run's median.
3. Require at least 3 occurrences, the newest no more than 45 days ago.

The user's own part of a charge is the amount minus the accepted shares of its shared expense. Matching uses the full charge, so a share accepted only for some months does not break a series; the item amount is the median own part, and an item whose own part is zero is omitted.

Item: name, latest category, currency, median own amount, occurrences, last date, `inEstimate`. Total: median amounts converted at current rates to the report currency; an unconvertible item stays listed and marks the total partial. The query reads at most 20,000 expenses, newest first; beyond that the response says `truncated` and `partial`.

`GET /reports/recurring-expenses?currency=&timeZone=` returns `{ currency, monthlyEstimate, partial, items }`. A pure util holds the rule; MCP `get_report` gains type `recurring_expenses`. UI: a `ReportsPage` section labelled "Estimated from your history", showing the rule in one sentence and ignoring the date, group and category filters.

## Known limits, stated in the UI and docs

- False positives: any similar expense paid monthly (rent, but also a habitual monthly purchase of similar size) is listed.
- Misses: weekly, annual and irregular cycles; price changes over 10%; renamed or provider-varying descriptions (reference numbers in the name); two charges of one subscription in a month; fewer than 3 occurrences.
- Refunds and reimbursements are income and are not deducted; only accepted shares of a shared expense are.
- Nothing can be dismissed or confirmed; that needs stored state and waits for evidence of noise.

## Risks

- A provider that embeds dates in names yields an empty list. Measure on real data before loosening the matching.
