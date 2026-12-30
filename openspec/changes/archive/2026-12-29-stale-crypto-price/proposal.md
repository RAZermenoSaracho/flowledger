## Why

When Binance cannot be reached, the last price list keeps being used and nothing says it is outdated (Odoo #291). Stock and ETF quotes already do.

## What Changes

- A crypto holding valued from Binance reports a `marketQuote` (`provider: binance`), flagged `stale` once the list is older than two minutes: twice the 60-second refresh interval, the same rule as security quotes.
- The existing Stale label and net worth `stale_prices` disclosure then apply. Prices and totals do not change.

## Impact

- `GET /accounts/:id/holdings`, `/v1` and MCP holdings (`marketQuote` for crypto), net worth disclosure, Holdings tab.
