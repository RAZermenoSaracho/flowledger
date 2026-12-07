## ADDED Requirements

### Requirement: Group membership failures look like a missing group
Any request that names a group the caller is not a member of, including a `groupId` in a transaction body, SHALL receive the same `404` response as for a nonexistent group, on REST, `/v1` and MCP.

#### Scenario: Transaction names a foreign group
- **WHEN** a user creates a transaction with the `groupId` of a group they do not belong to
- **THEN** the response is `404` and identical to the response for a random `groupId`
