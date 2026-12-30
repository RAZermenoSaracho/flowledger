## Context

No recurrence field or series exists. Transactions have a name, amount, currency, date and optional category; charges are the personal net expense of `net-shared-expense-reporting`.

## Detection rule

Over `expense` transactions of the last 12 months that are not marked as settlements:
1. Group by normalized name (lowercased, trimmed, whitespace collapsed) and execution currency.
2. Within a group, split by similar amount: newest first, each charge joins the first set whose latest charge it is within 10% of. Identical charges on the same day count once. A one-off purchase or a second subscription of another price therefore does not hide a series.
3. In each set keep the latest consecutive run whose local-date gaps are 25 to 35 days.
4. Require at least 3 occurrences, the newest no more than 45 days ago.
5. Require the series to be at least a third of the same-name, same-currency charges (same-day duplicates removed) dated within its run. Splitting by amount would otherwise find "monthly" series in weekly spending. Half was rejected: it hides three subscriptions under one name, and a subscription beside two one-off purchases a month.

Item: name, latest category, currency, latest net charge (a median could be an amount never charged), occurrences, last date, `inEstimate`. Total: item amounts valued in the report currency as the reports do (applied account amount, else current rates); an unconvertible item stays listed and marks the total partial. The response carries the same conversion notes as the other reports (`excluded` currencies, `disclosures`, `pricesAsOf`). The query reads at most 20,000 expenses, newest first; beyond that the response says `truncated` and `partial`.

`GET /reports/recurring-expenses?currency=&timeZone=` returns `{ currency, monthlyEstimate, partial, truncated, excluded, disclosures, pricesAsOf, items }`. A pure util holds the rule; MCP `get_report` gains type `recurring_expenses`. UI: a `ReportsPage` section labelled "Estimated from your history", showing the rule in one sentence and ignoring the date, group and category filters.

## Known limits, stated in the UI and docs

- False positives: any similar expense paid monthly (rent, but also a habitual monthly purchase of similar size) is listed.
- Misses: weekly, annual and irregular cycles; a price change over 10% until three charges at the new price; renamed or provider-varying descriptions (reference numbers in the name); two charges at a similar price in one month; a subscription among more than two other same-name charges per occurrence. Random amounts from 50 to 150 still list an item for about 4% of weekly and 6% of two-weekly spenders (simulated); fewer than 3 occurrences.
- Amounts are gross: reimbursements and shares owed by others are not deducted.
- Nothing can be dismissed or confirmed; that needs stored state and waits for evidence of noise.

## Risks

- A provider that embeds dates in names yields an empty list. Measure on real data before loosening the matching.
