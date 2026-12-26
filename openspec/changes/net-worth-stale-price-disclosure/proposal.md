## Why

When a price refresh fails, the last stored price still counts toward net worth and the figure looks current (Odoo #276).

## What Changes

- The financial overview gains the disclosure code `stale_prices`, emitted when a counted holding is valued from a security quote already marked stale.
- The Dashboard and Profile show it next to net worth.
- The figure and the price integration do not change.

## Impact

- `packages/shared` (disclosure enum), `GET /reports/financial-overview`, web disclosure text. Net worth is not exposed over `/v1` or MCP.
