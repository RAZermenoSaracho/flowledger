## Why

A pending settlement request whose category, group or source account was deleted or archived can no longer be approved, and its sender can neither cancel nor replace it. Only the recipient's rejection frees the sender.

## What Changes

- The sender can withdraw their own pending settlement request (web, REST, `/v1`, MCP `withdraw_settlement`).
- New stored settlement status `withdrawn` and notification type `settlement_withdrawn` (additive enum migration).
- A separate endpoint and tool rather than widening reject: reject stays creditor-only, and the name states who may do what.

Rollback: the previous release cannot read a row holding a new enum value, so once a request has been withdrawn, rolling back the code alone breaks the reads that include that request or notification. Roll forward, or first set such rows to `rejected` / `settlement_rejected`, which needs owner approval.

## Capabilities

### New Capabilities
- `settlement-withdrawal`: a sender closes their own pending settlement request.

## Impact

`debts` services and routes, `/v1`, MCP, notifications and push text, Debts page, one Prisma migration.
