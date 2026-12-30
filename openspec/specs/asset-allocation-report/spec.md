# asset-allocation-report Specification

## Purpose
Show how invested wealth is split across asset types, as a current estimate of holdings only, on web, `/v1` and MCP.

## Requirements

### Requirement: Holdings by asset kind
The system SHALL report the current value and percentage of the user's holdings per asset kind, over non-archived accounts, using the same valuation as account holdings and net worth. The figures SHALL be labelled as current estimates of holdings only, excluding bank balances. Web, `/v1` and MCP SHALL expose the same data.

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

### Requirement: Missing prices make the report partial
A holding without a price or exchange rate SHALL be listed as excluded, the report SHALL be marked partial, and it SHALL never be counted as zero. Accounts of a holding type with no holdings SHALL be named.

#### Scenario: Unpriced holding
- **WHEN** one holding has no price
- **THEN** the report is partial, names it, and computes percentages over the valued total

### Requirement: Outdated prices are labelled
A holding valued from a market quote that is outdated, or an account converted with an outdated rate, SHALL be counted and named as not current, with the time of that price.

#### Scenario: Stale quote
- **WHEN** a holding is valued from a stored quote marked stale
- **THEN** the report counts it and names it, with the price time, as not current

### Requirement: Price age is shown
The report SHALL say that it uses the latest stored or entered prices and SHALL give the date of the oldest price in the total.

#### Scenario: Old manual price
- **WHEN** a counted holding has a manual price entered months ago and it is the oldest price
- **THEN** the report shows that date
