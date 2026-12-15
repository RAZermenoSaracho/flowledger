## ADDED Requirements

### Requirement: Invitation wording follows debt direction

The awaiting-acceptance invitation summary SHALL describe the debt in the direction of the origin transaction: for an expense share the participant owes the owner, for an income share the owner owes the participant. When the origin type is unknown the wording SHALL be direction-neutral.

#### Scenario: Income share, participant view
- **WHEN** a participant views an invitation for an income-origin share
- **THEN** the summary says the owner will owe them the share

#### Scenario: Income share, owner view
- **WHEN** the owner views a pending invitation for an income-origin share
- **THEN** the summary says the owner owes the participant the share

#### Scenario: Expense share
- **WHEN** an invitation is for an expense-origin share
- **THEN** the summary says the owner asks the participant to cover it, and the owner view says the participant owes them
