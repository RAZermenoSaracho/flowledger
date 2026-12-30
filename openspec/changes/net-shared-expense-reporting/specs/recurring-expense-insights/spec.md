## ADDED Requirements

### Requirement: Recurring detection reads the personal net expense
Recurring-expense detection SHALL read the same personal net expense as budgets and net reports: the user's expense less others' accepted shares, and the user's accepted shares of another person's expense, summed per expense and currency, each once. The user's own expenses SHALL form series by their full amount; the amount shown and summed is the latest charge's net part, except that a latest net part of zero SHALL be replaced by the previous occurrence's, and a series whose latest two net parts are zero SHALL NOT be listed. Records marked as settlement SHALL never count or form a series. Refunds are not charges and SHALL NOT lower a series. An unknown rate, date or account currency SHALL be disclosed, never counted as zero or guessed. Another participant's records and categories SHALL NOT be exposed.

#### Scenario: Shared rent
- **WHEN** three monthly rents of 1000 each have 500 accepted by a friend
- **THEN** the payer and the friend each see a series of 500

#### Scenario: Settled share
- **WHEN** those shares are settled
- **THEN** both series and estimates are unchanged

#### Scenario: Not yet accepted
- **WHEN** the shares are still proposed
- **THEN** the payer sees 1000 and the friend sees nothing

#### Scenario: One month not accepted
- **WHEN** rents of 1000 in September, October and November have 500 accepted except in October
- **THEN** the payer sees one series of 500 with 3 occurrences

#### Scenario: Two allocations
- **WHEN** a friend has accepted 400 and another 100 of the same expense, three months running
- **THEN** the friend sees a series of 500

## MODIFIED Requirements

### Requirement: Estimated monthly repeating expenses
The system SHALL list the user's expenses that repeat monthly, being at least 3 occurrences with the same normalized name and currency, 25 to 35 days apart, within 10% of the latest charge, the newest at most 45 days old, within the last 12 months. It SHALL show an estimated monthly total. Transfers and income SHALL never be included. The result SHALL be labelled as an estimate and SHALL NOT create or change any data. Web, `/v1` and MCP SHALL expose the same data.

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

## REMOVED Requirements

### Requirement: Latest full charge
**Reason**: amounts are now the personal net expense.
**Migration**: none; see "Recurring detection reads the personal net expense".
