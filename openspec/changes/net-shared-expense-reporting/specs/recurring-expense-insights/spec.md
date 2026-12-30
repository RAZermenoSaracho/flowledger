## ADDED Requirements

### Requirement: Recurring detection reads the personal net expense
Recurring-expense detection SHALL read the same personal net expense as budgets and net reports: the user's expense less others' accepted shares, and the user's accepted share of another person's expense, each once. Records marked as settlement SHALL never count or form a series. Refunds are not charges and SHALL NOT lower a series. An unknown rate, date or account currency SHALL be disclosed, never counted as zero or guessed. Another participant's records and categories SHALL NOT be exposed.

#### Scenario: Shared rent
- **WHEN** three monthly rents of 1000 each have 500 accepted by a friend
- **THEN** the payer and the friend each see a series of 500

#### Scenario: Settled share
- **WHEN** those shares are settled
- **THEN** both series and estimates are unchanged

#### Scenario: Not yet accepted
- **WHEN** the shares are still proposed
- **THEN** the payer sees 1000 and the friend sees nothing
