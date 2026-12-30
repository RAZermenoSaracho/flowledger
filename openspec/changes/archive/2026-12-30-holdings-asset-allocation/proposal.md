## Why

Holdings are valued per account; users cannot see how invested wealth is split across asset types. Odoo task #147.

## What Changes

- One read-only breakdown of holdings value by asset kind (crypto, cash, stock, ETF, other) in the preferred or selected currency.
- A section on the existing Reports page; the same data on `/v1` and MCP `get_report`.
- Not included: breakdown by account or instrument, charts, bank balances, returns, history, targets.

## Capabilities

### New Capabilities

- `asset-allocation-report`: holdings value by asset kind.

### Modified Capabilities

- `public-rest-api`: adds `GET /v1/reports/asset-allocation`.

## Impact

No schema change. Reports module; a small addition to the holdings valuation; Reports page; `/v1`, MCP; `docs/domains/reports.md`, `docs/api/`.
