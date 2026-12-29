## ADDED Requirements

### Requirement: Shared expenses count the net responsibility
Budgets and every net report figure SHALL deduct from a user's shared expense each other participant's share once it is accepted, in the expense's category, currency and date. Pending, rejected and withdrawn shares SHALL NOT be deducted. A manual participant's share is accepted by definition. Settling a deducted share SHALL NOT deduct it again, and the income a settlement creates for it SHALL NOT count as net income. Gross figures SHALL be unchanged and no transaction SHALL be created or modified.

#### Scenario: Progressive acceptance
- **WHEN** a 3000 expense has two proposed shares of 1000 and the participants accept one after the other
- **THEN** spent is 3000, then 2000, then 1000

#### Scenario: Settlement
- **WHEN** an accepted share is settled, with or without an expense offset category
- **THEN** spent does not change and net income does not rise

#### Scenario: Sharing removed
- **WHEN** the expense's sharing is removed after a settlement filed under an offset category
- **THEN** no share is deducted and that income reimburses the category again
