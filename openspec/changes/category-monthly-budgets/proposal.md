## Why

Users see spending per category only after the fact and cannot set a limit, although the plan copy already advertises budgeting. Odoo task #148.

## What Changes

- One standing monthly limit per personal expense category, with spent, remaining and percentage for the current month.
- Spent is the category report's own net expense figure for that month, so the two cannot disagree.
- Set or clear the limit through the existing category update (web, REST, `/v1`, MCP); one new read for progress.
- Progress on the existing Categories page. No new page.
- Not included: threshold alerts (follow-up), per-month amounts, rollover, group budgets, past-month view, forecasting.

## Capabilities

### New Capabilities

- `category-budgets`: monthly category limits and their progress.

### Modified Capabilities

- `public-rest-api`: adds `GET /v1/categories/budgets`.

## Impact

One Prisma migration (two nullable columns on `CategoryUser`); categories and reports modules; `packages/shared` category schemas; Categories page; `/v1`, MCP; `docs/domains/transactions/categories.md`, `docs/domains/reports.md`, `docs/api/`, `docs/architecture/data-model.md`.
