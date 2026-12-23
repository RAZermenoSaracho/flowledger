## Why

Users cannot say what they are saving for or see how far along they are. Odoo task #150, first and simplified slice.

## What Changes

- An account may carry one savings goal: a target amount in the account's currency and an optional target date.
- Progress is the account's existing balance, or its holdings value for investment and crypto accounts.
- Shown on the existing account form and account list. Set through the existing account update on web, REST, `/v1` and MCP.
- Not included: goal records separate from accounts, several goals per account, contributions, on-track trajectory, projections, returns, retirement planning, categories, priority, statuses, notifications.

## Capabilities

### New Capabilities

- `savings-goals`: a target on an account and its progress.

### Modified Capabilities

None.

## Impact

One Prisma migration (two nullable columns on `Account`); accounts module; shared account update schema; account pages; `docs/domains/accounts/README.md`, `docs/api/`, `docs/architecture/data-model.md`. No new route or MCP tool.
