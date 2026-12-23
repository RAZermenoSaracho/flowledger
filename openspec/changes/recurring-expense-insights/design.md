## Context

No recurrence field or series exists. Transactions have a name, gross amount, currency, date and optional category.

## Detection rule

Over `expense` transactions of the last 12 months:
1. Group by normalized name (lowercased, trimmed, whitespace collapsed) and execution currency.
2. Within a group, split by similar amount: newest first, each charge joins the first set whose latest charge it is within 10% of. Identical charges on the same day count once. A one-off purchase or a second subscription of another price therefore does not hide a series.
3. In each set keep the latest consecutive run whose local-date gaps are 25 to 35 days.
4. Require at least 3 occurrences, the newest no more than 45 days ago.

Item: name, latest category, currency, latest charge (a median could be an amount never charged), occurrences, last date, `inEstimate`. Total: item amounts converted at current rates to the report currency; an unconvertible item stays listed and marks the total partial. The query reads at most 20,000 expenses, newest first; beyond that the response says `truncated` and `partial`.

`GET /reports/recurring-expenses?currency=&timeZone=` returns `{ currency, monthlyEstimate, partial, items }`. A pure util holds the rule; MCP `get_report` gains type `recurring_expenses`. UI: a `ReportsPage` section labelled "Estimated from your history", showing the rule in one sentence and ignoring the date, group and category filters.

## Known limits, stated in the UI and docs

- False positives: any similar expense paid monthly (rent, but also a habitual monthly purchase of similar size) is listed.
- Misses: weekly, annual and irregular cycles; a price change over 10% until three charges at the new price; renamed or provider-varying descriptions (reference numbers in the name); two charges at a similar price in one month; fewer than 3 occurrences.
- Amounts are gross: reimbursements and shares owed by others are not deducted.
- Nothing can be dismissed or confirmed; that needs stored state and waits for evidence of noise.

## Risks

- A provider that embeds dates in names yields an empty list. Measure on real data before loosening the matching.
