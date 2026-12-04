# interface-parity Specification

## Purpose
Defines the rule that every settlement and debt operation available in the web app is also available on REST, the public v1 API and MCP, acting only as the credential user.

## Requirements

### Requirement: Debts and Transactions operations have full interface parity

Every user-facing operation in Debts (debts, settlement requests including batch, approve, reject, batch approve, direct settle, hide, reversal request, approve, reject, cancel and preview, shared expense create, update, accept, reject, delete, unshare, participant add and remove, group categories used by sharing) and Transactions (create, read, search, update, delete, sharing, imports review, relations) SHALL be available on the web app, REST, `/v1` and MCP, backed by the same shared service and the same shared Zod schema. Batch operations SHALL be capped at 50 entries on every interface. Documented exceptions (browser-only flows, `filtered` batch selection, group delete, audit-only corrections) SHALL be listed in `docs/PUBLIC_API.md`; no operation SHALL be silently omitted.

#### Scenario: Matrix test
- **WHEN** the parity test suite runs
- **THEN** every row of the parity matrix is exercised on `/v1` and MCP with a write credential and succeeds

### Requirement: Credentials never exceed the user, the scope or the counterparty

A `read` credential SHALL NOT mutate on `/v1` (403) or MCP (write tools absent). A `write` credential SHALL go through the same ownership, consent, blocking and invariant checks as the web app and SHALL act only as its own user: no route or tool SHALL accept a user id to act as, and calling a counterparty-only operation as the wrong party SHALL return 404. Every write SHALL be audited (`/v1` operation name or `mcp.<tool>`). Tools that change another user's data, ledger entries or debt SHALL say so in their description and carry `destructiveHint` where irreversible.

#### Scenario: Read key
- **WHEN** a read-only key calls any new write route or lists MCP tools
- **THEN** routes return 403 and no write tool is listed

#### Scenario: Agent as counterparty
- **WHEN** the requester's credential approves their own reversal attempt
- **THEN** the response is 404 and nothing changes
