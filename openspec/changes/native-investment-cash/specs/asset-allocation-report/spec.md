## MODIFIED Requirements

### Requirement: Holdings by asset kind
The system SHALL report the current value and percentage of the user's holdings per asset kind, over non-archived accounts, using the same valuation as account holdings and net worth. The figures SHALL be labelled as current estimates of holdings only, including the cash of investment and crypto accounts and excluding other account balances. Web, `/v1` and MCP SHALL expose the same data.

#### Scenario: Two kinds
- **WHEN** a user holds 750 in crypto and 250 in ETF in the report currency
- **THEN** the report shows total 1000 with 75% and 25%

#### Scenario: Archived account
- **WHEN** an account with holdings is archived
- **THEN** its holdings are not counted

#### Scenario: No holdings
- **WHEN** the user has no holdings
- **THEN** an empty state is shown and no percentages

#### Scenario: Isolation
- **WHEN** another user holds assets
- **THEN** they never appear in this user's report

Positive account cash SHALL count under Cash. Negative account cash SHALL be left out of the slices, the account named and the report marked partial.

#### Scenario: Account cash
- **WHEN** an investment account has cash 150 and a stock valued at 850
- **THEN** Cash is 150 (15%) and Stock 850 (85%)

### Requirement: Missing prices make the report partial
A holding without a price or exchange rate SHALL be listed as excluded, the report SHALL be marked partial, and it SHALL never be counted as zero. Accounts of a holding type with no holdings and no cash SHALL be named.

#### Scenario: Unpriced holding
- **WHEN** one holding has no price
- **THEN** the report is partial, names it, and computes percentages over the valued total
