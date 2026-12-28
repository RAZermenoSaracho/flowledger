## Why

The home Dashboard shows misleading figures (Odoo #227, immediate slice). Income and expenses are all-time with no period label, "Current balance" is all-time gross income minus gross expenses rather than money held, the chart plots gross expenses next to a net-expenses card, and loading or failed requests render as zero.

## What Changes

- Income and Net expenses cover the current calendar month in the user's time zone and say so.
- "Current balance" is replaced by the existing net worth estimate from `GET /reports/financial-overview`, labelled as an estimate, with its partial, awaiting-acceptance and disclosure notes.
- The cashflow chart plots the report figures (income and net expenses), matching the cards and the Reports page.
- Every Dashboard block shows its own loading and error state; no placeholder zeros.
- Currency conversion at current rates is stated.

Not included: redesign, new cards (savings rate, top categories), clickable recent rows. Those belong to the Phase 3 evolution of #227.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `dashboard`: period, labels, net worth figure, chart series, loading/error states.

## Impact

Web only: `pages/Dashboard`, the financial overview hook and disclosure texts (moved to shared folders because the Dashboard is their second consumer), `ReportQuery` gains the optional `timeZone` the API already accepts. No API, `/v1`, MCP, schema or migration change. `summary.currentBalance` stays in the API contract; only its meaning is documented.

## Owner decision

Approved: show the estimated net worth, clearly labeled when incomplete; never present a misleading financial figure.
