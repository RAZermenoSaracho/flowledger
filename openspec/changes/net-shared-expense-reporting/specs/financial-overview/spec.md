## MODIFIED Requirements

### Requirement: Monthly savings rate
The savings rate SHALL be (net income - net expenses) / net income x 100 for the last complete calendar month in the user's local time zone, shown as a percentage with the month named and labeled as based on recorded transactions. Net income SHALL be FlowLedger's existing report value, which excludes reimbursement offsets. Transfers SHALL be excluded, card purchases SHALL count on their purchase date, a shared expense SHALL count less its accepted shares and the user's own accepted shares of others' expenses SHALL count, in the expense's month, and records marked as settlements SHALL NOT count. Pending imported transactions SHALL NOT count until reviewed.

#### Scenario: Positive rate
- **WHEN** last month has net income 1000 and net expenses 750
- **THEN** the rate is 25% for that named month

#### Scenario: Expenses above income
- **WHEN** net expenses exceed net income
- **THEN** a negative rate is shown

#### Scenario: Zero or negative income
- **WHEN** net income is zero or negative
- **THEN** the rate is unavailable, not zero or infinity

#### Scenario: No data
- **WHEN** the month has no income or expense transactions
- **THEN** the metric shows "not enough data"

#### Scenario: Transfers and pending imports
- **WHEN** the month contains transfers and pending imported transactions
- **THEN** neither changes the rate

#### Scenario: Local calendar
- **WHEN** a transaction falls in a different month in the user's time zone than in UTC
- **THEN** it is counted in the user's local month, using the supplied `timeZone`

#### Scenario: Missing rate
- **WHEN** a rate needed for the month is missing
- **THEN** the savings rate is unavailable, and net worth and the rest of Profile are unaffected
