## ADDED Requirements

### Requirement: Group member roles

`PATCH /v1/groups/:id/members/:userId` with `{ "role": "admin" | "member" }` SHALL set a member's role, requires `write` scope, and is audited as `group.update_member_role`. Only admins of the group can call it; a non-admin or non-member receives 404. Demoting the last admin, and `DELETE /v1/groups/:id/members/:userId` removing or leaving as the last admin, SHALL return 409 with no change.

#### Scenario: Promote then demote
- **WHEN** an admin promotes a member and later demotes the original admin
- **THEN** both calls succeed and the group keeps one admin

#### Scenario: Last admin
- **WHEN** the only admin demotes themself or leaves
- **THEN** the response is 409 and the membership is unchanged

#### Scenario: Concurrent departures
- **WHEN** two admins of a two-admin group leave at the same time
- **THEN** at most one succeeds and the group keeps an admin
