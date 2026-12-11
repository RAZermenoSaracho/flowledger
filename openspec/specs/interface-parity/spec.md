# interface-parity Specification

## Purpose
Defines the rule that every settlement and debt operation available in the web app is also available on REST, the public v1 API and MCP, acting only as the credential user.

## Requirements

### Requirement: Debts and Transactions operations have full interface parity

Every user-facing operation in Debts (debts, settlement requests including batch, approve, reject, batch approve, direct settle, hide, reversal request, approve, reject, cancel and preview, shared expense create, update, accept, reject, delete, unshare, participant add and remove, group categories used by sharing) and Transactions (create, read, search, update, delete, sharing, imports review, relations) SHALL be available on the web app, REST, `/v1` and MCP, backed by the same shared service and the same shared Zod schema. Batch operations SHALL be capped at 50 entries on every interface. Documented exceptions (browser-only flows, `filtered` batch selection, group delete, audit-only corrections) SHALL be listed in `docs/api/mcp.md`; no operation SHALL be silently omitted.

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

### Requirement: Account delete guard is identical on every interface
Web, REST, `/v1` and MCP SHALL delete an account through the same service: an account referenced by transactions or holdings SHALL require explicit confirmation on every interface, and an unconfirmed attempt SHALL fail with the same 409 message and counts without changing data.

#### Scenario: Unconfirmed delete on any surface
- **WHEN** an account with transactions is deleted without confirmation through REST, `/v1` or MCP
- **THEN** each returns the same confirmation-required message and the account is unchanged

### Requirement: Transactions keep their link to an archived account
Web, REST, `/v1` and MCP SHALL update a transaction through the same service: an `accountId` or `transferToAccountId` equal to the transaction's stored value SHALL be accepted even when that account is archived, so unrelated edits succeed; a changed link to, or a new transaction on, an archived account SHALL fail with 400. The web transaction account selectors SHALL omit archived accounts except the transaction's currently selected one, labelled "(archived)"; a restored account SHALL be selectable again.

#### Scenario: Unrelated edit of a transaction on an archived account
- **WHEN** a transaction linked to an archived account is edited (name, notes, or the same account id resent) through web, REST, `/v1` or MCP
- **THEN** the update succeeds and the historic account link is kept

#### Scenario: New or changed link to an archived account
- **WHEN** a transaction is created on, or re-pointed to, an archived account (source or destination) on any surface
- **THEN** the request fails with 400 and nothing changes

#### Scenario: Selector alternatives
- **WHEN** the transaction form lists accounts
- **THEN** archived accounts are not offered except the currently selected one, shown as "Name (archived)", and a restored account is offered again
