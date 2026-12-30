## MODIFIED Requirements

### Requirement: Material changes re-propose

For an `accepted` share, raising the share amount above the amount its participant accepted in the current currency, or flipping debt direction, SHALL set it to `proposed` and notify the participant. Raising back up to that amount, lowering, or editing non-financial fields SHALL keep it `accepted`. A `rejected` share SHALL return to `proposed` only when the owner changes its amount.

#### Scenario: Raised share
- **WHEN** the owner raises an accepted share above any amount its participant accepted
- **THEN** it becomes `proposed` and the participant gets `shared_expense_updated`

#### Scenario: Undo a mistaken lowering
- **WHEN** an accepted share lowered from 1000 to 100 is raised back to 1000, with or without payments
- **THEN** it stays `accepted`

#### Scenario: Direction flip
- **WHEN** the owner flips an accepted share's transaction between expense and income (no payments or pending requests)
- **THEN** it becomes `proposed` and the participant gets `shared_expense_updated`

#### Scenario: Lowered share keeps acceptance
- **WHEN** the owner lowers an accepted share
- **THEN** it stays `accepted` and the participant is notified

#### Scenario: Title edit
- **WHEN** only the title or description changes
- **THEN** acceptance is unchanged

#### Scenario: Rejected then new amount
- **WHEN** the owner changes a rejected share's amount
- **THEN** it becomes `proposed` again

### Requirement: Settled allocations and additional allocation lines

A fully paid allocation SHALL accept no new settlement request and MAY be lowered or cancelled. Its user and direction SHALL NOT change. A share with payments or a pending settlement request SHALL NOT be raised above its accepted amount; extra amounts SHALL be added as an additional allocation line for the same user, allowed only when every existing line of that user has payment activity, starting `proposed`. Accept and reject SHALL accept an optional `participantId` to answer one line; without it every proposed line of the caller on that expense is answered.

#### Scenario: Lower a settled allocation
- **WHEN** the owner lowers a fully paid expense-origin allocation and confirms
- **THEN** the share is lowered and the excess is owed back

#### Scenario: Edit a settled allocation
- **WHEN** the owner changes the user or direction of a settled allocation, or raises it above the accepted amount
- **THEN** the response is 400 and nothing changes

#### Scenario: Additional line rejected alone
- **WHEN** a participant rejects one additional line with its `participantId`
- **THEN** only that line becomes `rejected` and the settled line and debts are unchanged
