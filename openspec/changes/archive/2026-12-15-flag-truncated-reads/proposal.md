## Why

The monthly cashflow report silently drops the newest rows past 100,000 matching transactions, and an unpaginated transaction read silently returns at most 10,000 rows. Both present a partial figure as complete (Odoo #167).

## What Changes

- Cashflow reads one extra row; when the cap is exceeded the response carries `partial: true` and the report is computed from the oldest `MAX_CASHFLOW_TRANSACTIONS` rows. The field is additive and always present.
- An unpaginated transaction list returns `meta.truncated: true` when more rows match than the maximum page size, using the sieve's existing `meta.total`.
- Web (Reports, Dashboard, Transactions) shows a short partial-data notice; REST, `/v1` and MCP (`get_report`) expose the same field, and the MCP report text says the figure is partial.
- SQL aggregation is not part of this change. Imported transactions already return an untruncated `total`.

## Capabilities

### Modified Capabilities
- `list-pagination`: an unpaginated transaction read discloses truncation.
- `public-rest-api`: the cashflow report discloses a truncated read.

## Impact

- Code: `reports/services/read.service.ts`, `reports/controllers/read.controller.ts`, `transactions/services/read.service.ts`, MCP report tool, `packages/shared` schemas/types, web Reports/Dashboard/Transactions pages (+ tests).
- Docs: `docs/api/`, `docs/domains/`. Additive contract change; no schema migration or data reset.
