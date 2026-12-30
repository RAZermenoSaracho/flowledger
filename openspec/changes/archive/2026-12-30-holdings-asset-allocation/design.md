## Context

`valueAccountHoldings` is the single valuation used by account endpoints and net worth. Each holding's `value` string is rounded for display; account aggregates round once from exact values.

## Decisions

- Reuse `valueAccountHoldings` for the caller's non-archived investment and crypto accounts. Give it an optional `onExact(holding, exact)` callback so kind sums use unrounded values instead of re-adding display strings. No second valuation.
- Sum exact values per (account currency, kind), convert each sum once with `valueInCurrency`, then add per kind. `total` is the sum of the rows, so rows always add up. Net worth rounds each account in the account's currency and then converts, so the two can differ, per account, by up to half a minor unit of the account currency times the rate, plus the rounding of each kind (USD 10.005 at 20 MXN is 200.20 there and 200.10 here).
- `GET /reports/asset-allocation?currency=` returns `{ currency, total, partial, rows: [{ kind, value, percent }], excluded: [label], stale: [{ name, asOf }], accountsWithoutHoldings: [name], oldestPriceAt }`. `stale` names counted holdings valued from an outdated quote (`marketQuote.stale`, crypto included) and accounts converted with an outdated rate (the same display converter as net worth), with the price time. `excluded` lists holdings with no price or rate, and accounts whose conversion fails. Percentages are of the valued total, one decimal, so they may not add to exactly 100.0.
- MCP: `get_report` gains type `asset_allocation`.
- UI: a section of `ReportsPage` with its own query and heading "Holdings only, current estimate"; it follows the currency selector and ignores the date, group and category filters, and says so. Hidden detail: empty state when there are no holdings.

## Risks

- Cached market prices can be old; outdated ones are named with their time, and the section links to the account holdings view.
