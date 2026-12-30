## ADDED Requirements

### Requirement: Transaction filters open from a link

The system SHALL apply the filters of a Transactions link that a user could set in the filter panel, and ignore any other.

#### Scenario: Another user's id
- **WHEN** a link filters by an account or category the user does not own
- **THEN** the list and totals are empty and no error says whether the record exists

### Requirement: Totals of the filtered list

The system SHALL show totals computed by the server over every matching record, income and expenses apart, one amount per original currency, and SHALL label a converted total as estimated or partial when it is.

#### Scenario: Mixed currencies with a missing rate
- **WHEN** the matching records use several currencies and one has no rate
- **THEN** each currency shows its own exact sum and the converted total is labelled partial, naming the currency

### Requirement: Returning to Reports

The system SHALL restore the report filters and open records panels when the user returns with Back.

#### Scenario: Back from a record
- **WHEN** the user opens a record from "Show records" and goes back
- **THEN** the same filters and the same panel are shown
