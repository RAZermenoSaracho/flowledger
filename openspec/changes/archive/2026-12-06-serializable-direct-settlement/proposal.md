# Proposal

## Why

Odoo #206. `settleDebtDirectly` runs in a default-isolation (Read Committed) transaction guarded only by a `paidAmount` compare-and-set, and marks the shared expense `settled` in a second, separate step. Approval, hide and reversal already run in Serializable transactions (`runSerializable`). Direct settle is now reachable from REST, `/v1` and MCP, so more clients can race it against approvals, reversals and expense deletion. The `settled` update outside the transaction can also lag or be skipped if the process stops between the two steps.

## What Changes

- `settleDebtDirectly` and `approveSettlement` run through `runSerializable`; a serialization failure or deadlock becomes a deterministic `409` "please retry", with no partial writes.
- The shared expense `settled` update runs inside the direct-settle transaction.
- `approveBatchSettlements` keeps its per-entry semantics: each entry is its own Serializable approval, and a 409 is reported as a failed entry.
- No contract change other than the documented `409` retry response on `POST /debts/:id/settle` and `POST /settlements/:id/approve`. No migration, no data reset.

## Capabilities

### Modified Capabilities
- `settlement-transactions`: direct settlement and approval are isolated against concurrent writers.

## Impact

- `apps/api/src/modules/debts/services/update.service.ts` and its unit tests; a new integration test under `apps/api/src/tests/integration/`.
- `docs/domains/sharing/debts-and-settlements.md`, `docs/api/rest-v1.md`.
