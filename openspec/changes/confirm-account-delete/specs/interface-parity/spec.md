## ADDED Requirements

### Requirement: Account delete guard is identical on every interface
Web, REST, `/v1` and MCP SHALL delete an account through the same service: an account referenced by transactions or holdings SHALL require explicit confirmation on every interface, and an unconfirmed attempt SHALL fail with the same 409 message and counts without changing data.

#### Scenario: Unconfirmed delete on any surface
- **WHEN** an account with transactions is deleted without confirmation through REST, `/v1` or MCP
- **THEN** each returns the same confirmation-required message and the account is unchanged
