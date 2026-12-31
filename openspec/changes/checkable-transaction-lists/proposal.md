## Why

A report figure can only be checked by hand if the records behind it can be listed and added up (#300 step 2). The Transactions filters could not be opened from a link, the list showed no total, and Reports lost its filters on Back.

## What Changes

- `/transactions?filters=…` opens the list with filters applied; only conditions the filter panel offers are applied.
- The list shows the totals of everything it matches: income and expenses apart, per original currency, plus the converted total, labelled estimated or partial. `GET /transactions/summary` adds `byCurrency`.
- Reports keeps filters, amount mode, currency, open "Show records" panels and scroll position through browser Back and a record's Back link.

Out of scope: links from report figures to these lists and "Rounding" lines (step 3).

## Impact

- API: additive field on `/transactions/summary` (web, `/v1`, MCP).
- Web: Transactions page, Reports page, "Show records".
- No database change.
