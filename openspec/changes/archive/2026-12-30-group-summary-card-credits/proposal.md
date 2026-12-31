## Why

The group summary counted card payments, refunds and cashback tagged to a group as group income, inflating income and balance.

## What Changes

- The group summary excludes card credits from income, with the filter personal reports use.
- Offset income filed in the group (card refunds, reimbursements) reduces group expenses instead of counting as income.

## Capabilities

### Modified Capabilities

- `credit-card-accounts`: card credits are not group income.

## Impact

`GET /groups/:id` summary on web, `/v1` and MCP. No schema change.
