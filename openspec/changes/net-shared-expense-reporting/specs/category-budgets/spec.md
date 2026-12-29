## ADDED Requirements

### Requirement: Shared expenses count the net responsibility
Budgets and every net report figure SHALL deduct from a user's shared expense each other participant's share once it is accepted, in the expense's category, currency and date. Pending, rejected and withdrawn shares SHALL NOT be deducted. A manual participant's share is accepted by definition. Each share SHALL be converted from its own currency. A share is deducted only while accepted. Settlement money SHALL NOT count again: the income a settlement creates SHALL NOT count as net income or reimbursement up to the settled amount, whatever later happens to the share; any amount above it is ordinary income. Gross figures SHALL be unchanged and no transaction SHALL be created or modified.

#### Scenario: Progressive acceptance
- **WHEN** a 3000 expense has two proposed shares of 1000 and the participants accept one after the other
- **THEN** spent is 3000, then 2000, then 1000

#### Scenario: Settlement
- **WHEN** an accepted share is settled, with or without an expense offset category
- **THEN** spent does not change and net income does not rise

#### Scenario: Sharing removed
- **WHEN** the expense's sharing is removed after a settlement filed under an offset category
- **THEN** no share is deducted and that income reimburses the category again

#### Scenario: Edited settlement income
- **WHEN** the income of a 1000 settlement is edited to 5000
- **THEN** net income counts 4000 of it

#### Scenario: Currency edit
- **WHEN** a USD 200 expense with an accepted share of 50 is changed to MXN 3600
- **THEN** USD 50, converted, is deducted
