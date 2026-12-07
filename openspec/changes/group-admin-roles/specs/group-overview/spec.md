## ADDED Requirements

### Requirement: Group admins manage member roles

A Group SHALL have one or more admins. In an active Group an admin SHALL be able to promote a member to admin and demote an admin to member from the members list. Removing, demoting or leaving as the last remaining admin SHALL be refused with a visible error and the membership SHALL stay unchanged; the Group is then archived or deleted instead. Nobody SHALL be promoted automatically.

#### Scenario: Promote a member
- **WHEN** an admin chooses Make admin for a member
- **THEN** the member's role becomes admin

#### Scenario: Last admin cannot demote or leave
- **WHEN** the only admin demotes themself, is removed, or leaves
- **THEN** the request is refused with the last-admin message and the roles are unchanged

#### Scenario: Second admin allows leaving
- **WHEN** a Group has two admins and one leaves
- **THEN** the departure succeeds and the other remains admin
