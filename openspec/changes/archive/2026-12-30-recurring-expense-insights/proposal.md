## Why

Users cannot see which of their expenses repeat every month or roughly how much those add up to. Odoo task #151, insights only.

## What Changes

- A read-only list of expenses that look monthly, derived from recorded history, with an estimated monthly total.
- A section on the existing Reports page; the same data on `/v1` and MCP `get_report`.
- Replaces the task's `isRecurring` flag, bulk marking, search condition and confirm or dismiss actions for this release.
- Not included: any stored series, non-monthly cycles, future transactions, reminders, forecasting.

## Capabilities

### New Capabilities

- `recurring-expense-insights`: estimated monthly repeating expenses.

### Modified Capabilities

- `public-rest-api`: adds `GET /v1/reports/recurring-expenses`.

## Impact

No schema change. Reports module; Reports page; `/v1`, MCP; `docs/domains/reports.md`, `docs/api/`.
