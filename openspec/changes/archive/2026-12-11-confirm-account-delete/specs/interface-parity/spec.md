## ADDED Requirements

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

