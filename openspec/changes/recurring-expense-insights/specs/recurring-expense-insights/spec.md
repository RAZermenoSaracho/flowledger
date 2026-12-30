## ADDED Requirements

### Requirement: Estimated monthly repeating expenses
The system SHALL list the user's expenses that repeat monthly, being at least 3 occurrences with the same normalized name and currency, 25 to 35 days apart, within 10% of the latest charge, the newest at most 45 days old, within the last 12 months. It SHALL show an estimated monthly total. Transfers and income SHALL never be included. The result SHALL be labelled as an estimate and SHALL NOT create or change any data. Web, `/v1` and MCP SHALL expose the same data. Records marked as settlement SHALL never be included.

#### Scenario: Subscription
- **WHEN** an expense named "Netflix" of 199 is recorded on the 5th of three consecutive months, the last within 45 days
- **THEN** it is listed with amount 199 and counted in the monthly estimate

#### Scenario: Too few or irregular
- **WHEN** an expense has two occurrences, or gaps of one week
- **THEN** it is not listed

#### Scenario: Stopped
- **WHEN** the newest occurrence is older than 45 days
- **THEN** it is not listed

#### Scenario: Nothing found
- **WHEN** no expense qualifies
- **THEN** an empty state explains the rule

#### Scenario: Isolation
- **WHEN** another user has repeating expenses
- **THEN** they never appear

### Requirement: Settlement payments are left out
A record marked as a settlement SHALL NOT be read for this report, since it is money moving between people, not spending.

#### Scenario: Monthly paybacks
- **WHEN** three monthly settlement payments and an ordinary monthly expense exist
- **THEN** only the ordinary expense is listed

### Requirement: Partial total is labelled
An item whose currency cannot be converted SHALL stay listed in its own currency and the monthly estimate SHALL be marked partial. An estimate that uses an outdated price SHALL say so.

#### Scenario: Missing rate
- **WHEN** one item has no rate to the report currency
- **THEN** the estimate excludes it and is marked partial

### Requirement: Latest net charge
The amount of an item SHALL be its latest charge as the user's personal net expense: the user's expense less others' accepted shares, or the user's accepted share of another person's expense.

#### Scenario: Small price change
- **WHEN** a series of 100 is followed by a charge of 105
- **THEN** it is listed with amount 105

### Requirement: Other charges with the same name
Charges of a different amount under the same name SHALL NOT hide a series, and identical charges on the same day SHALL count once.

#### Scenario: One-off purchase
- **WHEN** six monthly charges of 10 and one charge of 150 share a name
- **THEN** the series of 10 is listed

### Requirement: Bounded history
The system SHALL read a bounded number of expenses and SHALL mark the result partial when older ones were not read.

#### Scenario: Too much history
- **WHEN** more expenses than the limit exist in the last 12 months
- **THEN** the newest are used and the result is marked partial

### Requirement: Frequent spending is not a series
A series SHALL be listed only if it is at least a third of the same-name, same-currency charges dated within its run. This reduces but does not remove coincidental matches in weekly or two-weekly spending of varying amounts, and it hides a subscription among more than two other same-name charges per occurrence.

#### Scenario: Weekly purchases
- **WHEN** a store is charged every week with amounts cycling through 80, 95, 120, 70, 105, 88, 132 and 99
- **THEN** no item is listed
