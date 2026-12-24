## ADDED Requirements

### Requirement: Blocks prevent group member addition

Adding a group member SHALL be rejected with 400 "This user can't be invited." when the acting admin and the target user have a block in either direction, identically on the web API, `/v1` and MCP. No membership, category access or notification SHALL be created. Existing memberships SHALL be unaffected.

#### Scenario: Target blocked the admin
- **WHEN** an admin adds a user who has blocked them
- **THEN** the response is 400 with the generic message and nothing is created

#### Scenario: Admin blocked the target
- **WHEN** an admin adds a user they have blocked
- **THEN** the response is 400 with the generic message and nothing is created
