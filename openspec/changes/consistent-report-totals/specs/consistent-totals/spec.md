## ADDED Requirements

### Requirement: One rounding rule
Every converted report, budget, summary, cashflow and group figure SHALL add the amounts of each of its parts per source currency, convert each sum once and round it once to the target currency's minor units. A part with no rate SHALL be left out and disclosed, never counted as zero.

#### Scenario: Same records, same total
- **WHEN** three expenses of 1.00 are converted at rate 1.1549
- **THEN** the summary, category report, category records, budgets and cashflow each show 3.46

### Requirement: One time zone rule
Bare dates and months SHALL be local days of the request `timeZone`, else the profile zone, else UTC, on web, `/v1` and MCP, including the transaction list and summary. A group's shared budget month SHALL keep following the group's zone.

#### Scenario: Month end
- **WHEN** an expense is recorded at 2026-11-01T02:00Z and the request zone is America/Mexico_City
- **THEN** reports, cashflow and the transaction list and summary put it in October
