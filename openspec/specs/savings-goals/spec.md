# savings-goals Specification

## Purpose
Define the optional savings goal of an account: one amount and date per account, with progress computed from recorded figures.

## Requirements

### Requirement: One goal per account
The system SHALL let a user set, change and clear one savings goal on their own non-credit-card account: a positive target amount in the account's currency and an optional target date, through the account update on the web, REST, `/v1` and MCP. A date without an amount and a goal on a credit card SHALL be rejected with 400. Changing the account to a credit card or changing its currency SHALL clear the goal, unless the request states a new amount (the date is then kept); a credit card never has one.

#### Scenario: Card rejected
- **WHEN** a goal is set on a credit card account
- **THEN** the response is 400

#### Scenario: Foreign account
- **WHEN** a user sets a goal on another user's account
- **THEN** the response is not found and nothing changes

### Requirement: Progress from recorded figures
The system SHALL report the current amount (the account balance, or holdings value for investment and crypto accounts), remaining amount, percentage and, when a future target date exists, the amount needed per month. Goals SHALL never create or change transactions, balances, net worth or reports.

#### Scenario: Monthly requirement
- **WHEN** the target is 120000, the balance 20000 and the target date 20 calendar months ahead
- **THEN** the amount needed per month is 5000

#### Scenario: Past date
- **WHEN** the target date has passed and the target is not reached
- **THEN** the goal is marked overdue with no monthly amount

#### Scenario: Partial holdings
- **WHEN** a holding of the account has no price
- **THEN** the goal is marked partial

#### Scenario: Outdated price
- **WHEN** a holding is valued at a market price that has not refreshed
- **THEN** the account total behind the goal states the time of the oldest outdated price or rate (`holdingsValuation.outdatedAsOf`), and states none when all of it is current

### Requirement: Archived accounts show no goal
While an account is archived its goal SHALL NOT be reported; restoring the account SHALL show the same goal again.

#### Scenario: Archive and restore
- **WHEN** an account with a goal is archived and restored
- **THEN** the goal is hidden and then returns unchanged
