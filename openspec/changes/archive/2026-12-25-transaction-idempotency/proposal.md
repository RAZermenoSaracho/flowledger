## Why

A client or agent that retries a timed-out create records the money twice. Only notification ingest is protected (Odoo #172).

## What Changes

- `POST /transactions`, `POST /v1/transactions` accept an optional `Idempotency-Key` header; MCP `create_transaction` accepts an optional `idempotencyKey`. 1 to 128 characters, as for ingest.
- Repeating a key with the same payload creates nothing and returns the original transaction, with the same status and shape (its current state).
- Repeating a key with a different payload returns 409.
- Without a key nothing changes.

## Decisions

- New table `TransactionIdempotencyKey(userId, key, requestHash, transactionId, createdAt)`, primary key `(userId, key)`, cascade delete with its transaction and user. The database enforces uniqueness. A side table keeps the key and hash out of every transaction response.
- Scope is the user, not the credential: a key means one intended transaction whichever client sends it.
- `requestHash` is SHA-256 of the schema-parsed body.
- Flow, inside `createTransaction` so all three surfaces share it: look the key up first (a replay is not re-validated, so a since-archived account cannot turn a success into an error); else create transaction, shared expense and key row in one database transaction; on a unique violation (a concurrent twin) roll back, read the winner and apply the same hash comparison.
- Retention: the key lives as long as its transaction. No cleanup job. Deleting the transaction frees the key.

## Non-goals

Other create endpoints, a generic middleware, the web app sending keys (its Save is already single-flight).

## Capabilities

### New Capabilities

- `transaction-idempotency`: safe retries of transaction creation.

### Modified Capabilities

## Impact

`database/`, `packages/shared` (key schema, MCP tool input), `transactions` `create.service.ts` and `create.controller.ts`, MCP `tools.controller.ts`, `docs/api/rest-v1.md` and `mcp.md`. The notification worker passes no key.

## Migration (described, not written)

Create the table with its two foreign keys and an index on `transactionId`. No backfill. Rollback: drop the table.
