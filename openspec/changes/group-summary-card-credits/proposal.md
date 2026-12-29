## Why

The group summary counted card payments, refunds and cashback tagged to a group as group income, inflating income and balance.

## What Changes

- The group summary excludes card credits from income, with the filter personal reports use. Expenses are unchanged.

## Capabilities

### Modified Capabilities

- `credit-card-accounts`: card credits are not group income.

## Impact

`GET /groups/:id` summary on web, `/v1` and MCP. No schema change.
