## ADDED Requirements

### Requirement: Estimated monthly repeating expenses
The system SHALL list the user's expenses that repeat monthly, being at least 3 occurrences with the same normalized name and currency, 25 to 35 days apart, within 10% of their median amount, the newest at most 45 days old, within the last 12 months. It SHALL show an estimated monthly total. Transfers and income SHALL never be included. The result SHALL be labelled as an estimate and SHALL NOT create or change any data. Web, `/v1` and MCP SHALL expose the same data.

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

### Requirement: Partial total is labelled
An item whose currency cannot be converted SHALL stay listed in its own currency and the monthly estimate SHALL be marked partial.

#### Scenario: Missing rate
- **WHEN** one item has no rate to the report currency
- **THEN** the estimate excludes it and is marked partial

### Requirement: Own share of shared expenses
The amount of an item SHALL be the user's own part, the charge minus the accepted shares, while matching SHALL use the full charge.

#### Scenario: Shared rent
- **WHEN** a monthly expense of 1000 has an accepted share of 400 by another person
- **THEN** it is listed with amount 600 and counted as 600

### Requirement: Bounded history
The system SHALL read a bounded number of expenses and SHALL mark the result partial when older ones were not read.

#### Scenario: Too much history
- **WHEN** more expenses than the limit exist in the last 12 months
- **THEN** the newest are used and the result is marked partial
